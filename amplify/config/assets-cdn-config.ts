/**
 * CloudFront in front of the assets bucket. Every public read in the product goes through it.
 *
 * ─── This belongs in the storage stack ───
 *
 * WARNING: **`backend.createStack('cdn')` produces a circular dependency between nested stacks.** The coupling runs
 * both ways:
 *
 * | Edge | Why it exists |
 * |---|---|
 * | cdn → storage | The distribution's origin is the bucket |
 * | storage → cdn | `withOriginAccessControl` writes the OAC allow into the **bucket policy**, with a condition on `AWS:SourceArn` set to the distribution's ARN. The bucket policy is a resource in the bucket's stack |
 *
 * Neither edge is removable. Dropping the `SourceArn` condition would open the `cloudfront.amazonaws.com` principal to
 * any distribution in any account, which is the confused-deputy hole the condition closes. A bucket may hold only one
 * policy, so the statement cannot move to another stack. The distribution is therefore created in
 * `backend.storage.stack`.
 *
 * The cost: a distribution takes minutes to reach Deployed, so every storage change waits on it, and a failed
 * distribution rolls the storage stack back.
 *
 * WARNING: **`pnpm synth:check` does not catch this.** A cycle between nested stacks is found when the deployer orders
 * them, not when the constructs are built. `scripts/synth/find-stack-cycles.mjs` closes that gap.
 *
 * The same lesson applies to any Amplify-owned resource that a custom construct must both read and be named by: it
 * belongs in that resource's own stack.
 *
 * ─── The boundary is the bucket policy, not the behaviours ───
 *
 * Origin Access Control grants the distribution `s3:GetObject` over the **whole** bucket.
 *
 * So the deny below is expressed as **`NotResource` over the public prefixes**: CloudFront may read those and nothing
 * else, which fails closed. A zone added to `../storage/resource.ts` is refused here without anyone remembering this
 * file. The only way to get it wrong is to add a *public* zone and forget it. That yields a 403 someone notices, not a
 * leak nobody does.
 *
 * ─── Serving video ───
 *
 * | Setting | Why |
 * |---|---|
 * | CORS at the **edge** | Not an optimisation. See the cache-key warning |
 * | `GET`/`HEAD` only | Uploads go straight to S3, accelerated. A CDN that accepts no writes has no write path to get wrong |
 *
 * Range requests need no configuration, with one caveat. A player seeking through a video sends `Range:`. CloudFront
 * serves it from cache when it has the bytes, and otherwise asks S3, which supports ranges. Ranges must be ascending and
 * non-overlapping. A malformed multi-range request is answered with `200` and **the entire object** rather than `206`.
 * On video over a mobile connection that is the whole file.
 *
 * WARNING: **do not put `Origin` in the cache key, and do not let S3 answer CORS.** S3 returns
 * `Access-Control-Allow-Origin: *` today, which is safe to cache. `./assets-bucket-config.ts` has a TODO to narrow
 * `allowedOrigins`. From that day S3 returns a *specific* origin per request. Cached without varying on `Origin`, the
 * first caller's origin is served to everyone. A response headers policy applies CORS at the edge instead, identically
 * for every origin.
 *
 * NOTE: **no Origin Shield.** Every distribution has had regional edge caches at no extra cost, and they collapse
 * requests before S3. Origin Shield adds a further single-region layer at a per-request charge. It earns its cost in a
 * multi-CDN deployment or at a cache-miss volume we cannot yet measure.
 *
 * NOTE: **compression stays on and will not touch video.** CloudFront compresses only compressible content types, so an
 * MP4 passes through. A range request against a compressed object is expressed in compressed bytes, and no player
 * expects that.
 *
 * ─── Crawlers ───
 *
 * `/robots.txt` is served by a CloudFront Function rather than an object, because robots.txt is fetched **per hostname**
 * and this hostname needs its own. Inline means it lives in version control, deploys with the stack, and needs no upload
 * into a zone that has no writer.
 *
 * WARNING: **robots.txt is advisory and stops only crawlers that choose to read it.** The enforcing layer is AWS WAF,
 * deliberately not attached. Bot Control bills per million requests on the highest-volume surface in the product. AWS's
 * guidance is to run its `CategoryAI` rule in **Count** mode first, because a bot rule tuned on guesses blocks a video
 * player. Attaching it later is `webAclId` here plus a web ACL in `us-east-1` at `CLOUDFRONT` scope.
 *
 * TODO: the strongest control is a short-TTL **signed URL**. That is a product decision, not a default. Neither position
 * is in the specification. `.kiro/steering/deferred-decisions.md` holds both, and every cache behaviour here is
 * downstream of it.
 *
 * TODO(domain): set the product domain and its CDN alias here once chosen. Until then this serves from
 * `*.cloudfront.net`. An ACM certificate has to be in `us-east-1`.
 *
 * The mainland-China distribution is a different matter: a separate AWS partition, account and ICP licence, so it cannot
 * be this stack. That is why the published output names *an* assets CDN, not *the* CDN.
 */
import { Duration, type Stack } from 'aws-cdk-lib'
import {
  AllowedMethods,
  type BehaviorOptions,
  CachePolicy,
  Function as CloudFrontFunction,
  Distribution,
  FunctionCode,
  FunctionEventType,
  HttpVersion,
  PriceClass,
  ResponseHeadersPolicy,
  ViewerProtocolPolicy,
} from 'aws-cdk-lib/aws-cloudfront'
import { S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins'
import { Effect, PolicyStatement, ServicePrincipal } from 'aws-cdk-lib/aws-iam'
import type { IBucket } from 'aws-cdk-lib/aws-s3'
import { projectConfig } from './project-config'

interface SetupAssetsCdnProps {
  /** From `backend.storage.resources.bucket`. Readable by the distribution in part, never in whole. */
  readonly bucket: IBucket
  /**
   * `backend.storage.stack` — the bucket's own stack, never a new one.
   *
   * WARNING: a separate stack is a circular dependency, for the reason in the module JSDoc.
   */
  readonly scope: Stack
}

/**
 * How long the edge may keep an immutable asset: a year, safe because content under an immutable key never changes.
 */
const IMMUTABLE_ASSET_TTL = Duration.days(365)

// An allowlist: adding a private zone needs no change here. Adding a public one does, or CloudFront answers 403.
const PUBLIC_CDN_PREFIXES = ['profiles/*', 'public/*'] as const

// Opts out of model-training crawls by name and leaves search crawlers allowed.
// The training-only agents (Google-Extended, Applebot-Extended) are separate user agents from the search ones.
const ROBOTS_TXT_LINES = [
  `# ${projectConfig.displayName} asset CDN. Media only; no pages.`,
  '# Training crawlers are opted out by name. Search crawlers are not.',
  '',
  'User-agent: GPTBot',
  'User-agent: ClaudeBot',
  'User-agent: anthropic-ai',
  'User-agent: CCBot',
  'User-agent: Bytespider',
  'User-agent: meta-externalagent',
  'User-agent: Google-Extended',
  'User-agent: Applebot-Extended',
  'Disallow: /',
  '',
  'User-agent: *',
  'Disallow: /documents/',
]

// No cookies, query strings or headers in the key. minTtl is zero, so an object's own shorter Cache-Control is honoured.
function createImmutableAssetCachePolicy(scope: Stack): CachePolicy {
  return new CachePolicy(scope, 'ImmutableAssetCachePolicy', {
    comment: 'Immutable keys: a year at the edge, nothing in the cache key.',
    defaultTtl: IMMUTABLE_ASSET_TTL,
    enableAcceptEncodingBrotli: true,
    enableAcceptEncodingGzip: true,
    maxTtl: IMMUTABLE_ASSET_TTL,
    minTtl: Duration.seconds(0),
  })
}

// The function answers before the origin is consulted, so public/* needs no object.
function createRobotsTxtFunction(scope: Stack): CloudFrontFunction {
  const body = ROBOTS_TXT_LINES.join('\n')

  return new CloudFrontFunction(scope, 'RobotsTxtFunction', {
    code: FunctionCode.fromInline(`
function handler(event) {
  return {
    statusCode: 200,
    statusDescription: 'OK',
    headers: {
      'content-type': { value: 'text/plain; charset=utf-8' },
      'cache-control': { value: 'public, max-age=3600' },
    },
    body: ${JSON.stringify(body)},
  }
}
`),
    comment: 'Serves robots.txt at the edge. This hostname needs its own.',
  })
}

// NotResource makes this deny an allowlist. Scoped to the CloudFront principal, so owner and staff access through the identity pool is not cut.
function denyNonPublicPrefixesToCloudFront(bucket: IBucket): void {
  bucket.addToResourcePolicy(
    new PolicyStatement({
      actions: ['s3:GetObject'],
      effect: Effect.DENY,
      notResources: PUBLIC_CDN_PREFIXES.map((prefix) => bucket.arnForObjects(prefix)),
      principals: [new ServicePrincipal('cloudfront.amazonaws.com')],
    }),
  )
}

/**
 * Put a CloudFront distribution in front of the assets bucket, and return it so `backend.ts` can publish
 * its hostname to the clients.
 *
 * The deny goes on first: it is the boundary, and everything after it is tuning.
 *
 * WARNING: **the domain name changes if this distribution is ever replaced**, and every assets URL built from it changes with it.
 */
export function setupAssetsCdn({ bucket, scope }: SetupAssetsCdnProps): Distribution {
  denyNonPublicPrefixesToCloudFront(bucket)

  const readFromBucket: Omit<BehaviorOptions, 'cachePolicy'> = {
    allowedMethods: AllowedMethods.ALLOW_GET_HEAD,
    origin: S3BucketOrigin.withOriginAccessControl(bucket),
    // CORS at the edge, never from the origin — see the cache-key warning in the header.
    responseHeadersPolicy: ResponseHeadersPolicy.CORS_ALLOW_ALL_ORIGINS_AND_SECURITY_HEADERS,
    viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
  }

  return new Distribution(scope, 'AssetsDistribution', {
    additionalBehaviors: {
      // The function answers before the origin or the cache policy is consulted; both are present only
      // because a behaviour requires them.
      '/robots.txt': {
        ...readFromBucket,
        cachePolicy: CachePolicy.CACHING_OPTIMIZED,
        functionAssociations: [
          { eventType: FunctionEventType.VIEWER_REQUEST, function: createRobotsTxtFunction(scope) },
        ],
      },
      // Uses the managed one-day policy rather than the year above. A change still wants an invalidation.
      'public/*': { ...readFromBucket, cachePolicy: CachePolicy.CACHING_OPTIMIZED },
    },
    comment: `${projectConfig.displayName} assets: profiles and platform content. Everything else is denied at the bucket.`,
    // Covers `profiles/`, plus anything unmatched — which reaches S3 and is refused there.
    // Deliberately not a pattern list per zone: the deny is the boundary, so a behaviour cannot leak one.
    defaultBehavior: { ...readFromBucket, cachePolicy: createImmutableAssetCachePolicy(scope) },
    enableIpv6: true,
    httpVersion: HttpVersion.HTTP2_AND_3,
    priceClass: PriceClass.PRICE_CLASS_ALL,
  })
}
