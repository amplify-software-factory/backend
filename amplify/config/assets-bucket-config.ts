/**
 * Bucket-level settings on the assets bucket that `defineStorage` cannot express.
 *
 * Block public access explicitly, discard abandoned uploads, narrow CORS, and offer the accelerated upload endpoint.
 *
 * L1 throughout, because Amplify types the bucket it returns as `IBucket`, and no L2 setter is reachable.
 *
 * ─── Cost ───
 *
 * Three of the four are free. The lifecycle rule *saves* an unbounded amount rather than a small one: an incomplete
 * multipart upload bills for the parts already stored, with no expiry.
 *
 * WARNING: **Transfer Acceleration is the one that costs money**: per gigabyte on top of normal transfer, charged
 * whether or not the accelerated path proved faster. Enabling it is free; using it is not, and the client decides per
 * call.
 */
import type { CfnBucket } from 'aws-cdk-lib/aws-s3'

// A week, not shorter: uploadData resumes across backgrounding or a kill, and an earlier expiry turns a resume into a restart.
const ABORT_INCOMPLETE_UPLOAD_AFTER_DAYS = 7

/** Methods a client may use cross-origin. No `DELETE`: no zone grants it, so it is unreachable anyway. */
const ALLOWED_CORS_METHODS = ['GET', 'HEAD', 'POST', 'PUT']

// Amplify's own rule exposes these headers. Assigning corsConfiguration replaces that rule, so they are listed again here.
const SDK_READABLE_HEADERS = [
  'ETag',
  'x-amz-id-2',
  'x-amz-request-id',
  'x-amz-server-side-encryption',
]

// Pinned, not inherited: the S3 default could change, and this puts the answer in version control.
// Origin Access Control uses a distribution-scoped policy, which is not public, so these settings leave the CDN working.
function blockPublicAccess(cfnBucket: CfnBucket): void {
  cfnBucket.publicAccessBlockConfiguration = {
    blockPublicAcls: true,
    blockPublicPolicy: true,
    ignorePublicAcls: true,
    restrictPublicBuckets: true,
  }
}

// Deletes only parts of uploads never completed, so no finished object is lost.
// WARNING: assigning lifecycleConfiguration replaces the whole rule set. Add rules to the array below; never assign it twice.
function discardAbandonedUploads(cfnBucket: CfnBucket): void {
  cfnBucket.lifecycleConfiguration = {
    rules: [
      {
        abortIncompleteMultipartUpload: { daysAfterInitiation: ABORT_INCOMPLETE_UPLOAD_AFTER_DAYS },
        id: 'AbortIncompleteMultipartUploads',
        status: 'Enabled',
      },
    ],
  }
}

// Amplify's CORS rule without DELETE: no zone grants it, so no caller can use it.
// CORS is not authorization. TODO: allowedOrigins is still '*'; narrow it with the first browser upload.
function narrowCrossOriginRules(cfnBucket: CfnBucket): void {
  cfnBucket.corsConfiguration = {
    corsRules: [
      {
        allowedHeaders: ['*'],
        allowedMethods: ALLOWED_CORS_METHODS,
        allowedOrigins: ['*'],
        exposedHeaders: SDK_READABLE_HEADERS,
        id: 'ClientUploadsAndReads',
        maxAge: 3000,
      },
    ],
  }
}

// Acceleration is opt-in per request (the s3-accelerate endpoint), so enabling it changes nothing until a client asks.
// Use it for large uploads from far away; a small avatar does not repay the surcharge.
function offerAcceleratedUploads(cfnBucket: CfnBucket): void {
  cfnBucket.accelerateConfiguration = { accelerationStatus: 'Enabled' }
}

/**
 * Apply every bucket-level setting on the assets bucket.
 *
 * Each call sets a different property, so the calls read in the order a reviewer asks about them: what is exposed,
 * what is discarded, what a browser may attempt, how an upload arrives.
 */
export function setupAssetsBucket(cfnBucket: CfnBucket): void {
  blockPublicAccess(cfnBucket)
  discardAbandonedUploads(cfnBucket)
  narrowCrossOriginRules(cfnBucket)
  offerAcceleratedUploads(cfnBucket)
}
