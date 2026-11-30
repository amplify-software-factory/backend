import {
  CognitoIdentityClient,
  GetCredentialsForIdentityCommand,
  GetIdCommand,
} from '@aws-sdk/client-cognito-identity'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import type { Target } from './target.mts'

/**
 * One caller's view of the bucket: the identity id that `entity_id` names in `storage/resource.ts`, and an S3 client
 * signed with the credentials the identity pool issued for it.
 */
export interface StorageActor {
  bucket: string
  identityId: string
  region: string
  s3: S3Client
}

/**
 * The actor for a signed-in person (their ID token as the login) or for a guest (`null`). `null` means the pool
 * issued no identity or no credentials, which is itself a refusal.
 */
export async function storageActorFor(
  target: Target,
  idToken: string | null,
): Promise<StorageActor | null> {
  const { auth, storage } = target.outputs
  const cognito = new CognitoIdentityClient({ region: auth.aws_region })
  const Logins = idToken
    ? { [`cognito-idp.${auth.aws_region}.amazonaws.com/${auth.user_pool_id}`]: idToken }
    : undefined
  try {
    const { IdentityId } = await cognito.send(
      new GetIdCommand({ IdentityPoolId: auth.identity_pool_id, Logins }),
    )
    const { Credentials } = await cognito.send(
      new GetCredentialsForIdentityCommand({ IdentityId, Logins }),
    )
    if (
      !IdentityId ||
      !Credentials?.AccessKeyId ||
      !Credentials.SecretKey ||
      !Credentials.SessionToken
    ) {
      return null
    }
    return {
      bucket: storage.bucket_name,
      identityId: IdentityId,
      region: storage.aws_region,
      s3: new S3Client({
        credentials: {
          accessKeyId: Credentials.AccessKeyId,
          expiration: Credentials.Expiration,
          secretAccessKey: Credentials.SecretKey,
          sessionToken: Credentials.SessionToken,
        },
        region: storage.aws_region,
      }),
    }
  } catch {
    return null
  }
}

/** A key under one zone, for the identity: `documents/<identity id>/<label>-<timestamp>.txt`. */
export function zoneKey(zone: 'documents' | 'profiles', identityId: string, label: string): string {
  return `${zone}/${identityId}/${label}-${Date.now()}.txt`
}

/** The S3 error name a call fails with, or `null` when it succeeds. S3 names the refusal `AccessDenied`. */
export async function s3Outcome(call: () => Promise<unknown>): Promise<string | null> {
  try {
    await call()
    return null
  } catch (error) {
    return (error as { name?: string }).name ?? 'UNKNOWN'
  }
}

export function putObject(actor: StorageActor, key: string) {
  return actor.s3.send(
    new PutObjectCommand({
      Body: 'smoke',
      Bucket: actor.bucket,
      ContentType: 'text/plain',
      Key: key,
    }),
  )
}

export function getObject(actor: StorageActor, key: string) {
  return actor.s3.send(new GetObjectCommand({ Bucket: actor.bucket, Key: key }))
}

export function listZone(actor: StorageActor, prefix: string) {
  return actor.s3.send(new ListObjectsV2Command({ Bucket: actor.bucket, Prefix: prefix }))
}

/**
 * Deletes an object with the shell's own AWS credentials, as the ledger does for rows. A signed-in identity may write
 * its zone but not delete from it (`storage/resource.ts`), so the cleanup cannot use the identity.
 */
export function removeObject(actor: StorageActor, key: string) {
  return new S3Client({ region: actor.region }).send(
    new DeleteObjectCommand({ Bucket: actor.bucket, Key: key }),
  )
}
