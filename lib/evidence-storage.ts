import { getObjectStorageClient } from '@/lib/oci'

const STORAGE_ERROR_CODE = 'EVIDENCE_STORAGE_UNAVAILABLE'
const OBJECT_PREFIX = 'evidence/'

type ObjectStorageError = Error & {
  statusCode?: number
  code?: string
}

export class EvidenceStorageError extends Error {
  readonly code = STORAGE_ERROR_CODE

  constructor(operation: string, cause: unknown) {
    const message = cause instanceof Error ? cause.message : 'Unknown OCI error'
    super(`OCI evidence ${operation} failed: ${message}`)
    this.name = 'EvidenceStorageError'
  }
}

function storageConfig() {
  const namespaceName = process.env.OCI_NAMESPACE
  const bucketName = process.env.OCI_BUCKET_NAME
  if (!namespaceName || !bucketName) {
    throw new EvidenceStorageError(
      'configuration',
      new Error('OCI_NAMESPACE and OCI_BUCKET_NAME must be set'),
    )
  }
  return { namespaceName, bucketName }
}

function isNotFound(error: unknown) {
  const storageError = error as ObjectStorageError
  return storageError.statusCode === 404 || storageError.code === 'ObjectNotFound'
}

function objectName(filename: string) {
  return `${OBJECT_PREFIX}${filename}`
}

export async function storeEvidence(filename: string, bytes: Buffer, contentType: string) {
  try {
    await getObjectStorageClient().putObject({
      ...storageConfig(),
      objectName: objectName(filename),
      putObjectBody: bytes,
      contentLength: bytes.length,
      contentType,
    })
  } catch (error) {
    if (error instanceof EvidenceStorageError) throw error
    throw new EvidenceStorageError('upload', error)
  }
}

export async function removeEvidence(filename: string) {
  try {
    await getObjectStorageClient().deleteObject({
      ...storageConfig(),
      objectName: objectName(filename),
    })
  } catch (error) {
    if (isNotFound(error)) return
    if (error instanceof EvidenceStorageError) throw error
    throw new EvidenceStorageError('delete', error)
  }
}

export async function readEvidence(filename: string): Promise<Blob | null> {
  let response
  try {
    response = await getObjectStorageClient().getObject({
      ...storageConfig(),
      objectName: objectName(filename),
    })
  } catch (error) {
    if (isNotFound(error)) return null
    if (error instanceof EvidenceStorageError) throw error
    throw new EvidenceStorageError('read', error)
  }

  if (!response.value) return null
  try {
    const chunks: Buffer[] = []
    for await (const chunk of response.value) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    const bytes = Buffer.concat(chunks)
    const blobBytes = new Uint8Array(bytes.length)
    blobBytes.set(bytes)
    return new Blob([blobBytes])
  } catch (error) {
    throw new EvidenceStorageError('read', error)
  }
}
