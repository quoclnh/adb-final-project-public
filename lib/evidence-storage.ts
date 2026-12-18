import { getStore } from '@netlify/blobs'
import { readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

const STORE_NAME = 'careway-medical-evidence'

export function isNetlifyRuntime() {
  return Boolean(process.env.SITE_ID)
    || process.env.NETLIFY === 'true'
    || Boolean(process.env.CONTEXT)
}

export async function storeEvidence(filename: string, bytes: Buffer) {
  if (isNetlifyRuntime()) {
    await getStore(STORE_NAME).set(filename, new Blob([new Uint8Array(bytes)]))
    return
  }

  const directory = path.join(process.cwd(), 'public', 'uploads')
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, filename), bytes, { flag: 'wx' })
}

export async function removeEvidence(filename: string) {
  if (isNetlifyRuntime()) {
    await getStore(STORE_NAME).delete(filename)
    return
  }

  await rm(path.join(process.cwd(), 'public', 'uploads', filename), { force: true })
}

export async function readEvidence(filename: string): Promise<Blob | null> {
  if (isNetlifyRuntime()) {
    return getStore(STORE_NAME).get(filename, { type: 'blob' })
  }

  try {
    const bytes = await readFile(path.join(process.cwd(), 'public', 'uploads', filename))
    return new Blob([new Uint8Array(bytes)])
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
