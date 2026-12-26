/**
 * Copies of papers. The file goes from the phone straight into the private
 * storage of Supabase, with the login of the person who is using the app. The
 * storage rules (database/migrations/0013) let a worker use only the own
 * folder, and somebody else only copies that are shared right now. There are no
 * public addresses. The backend keeps the list and the permissions.
 */
import { LocalError } from '@/i18n'
import { api } from '@/services/api'
import { supabase } from '@/services/supabaseClient'
import type { FileKind, FilesHome } from '@/types/api'

const BUCKET = 'worker-files'
const MAX_BYTES = 5 * 1024 * 1024
const LONGEST_SIDE = 2000
const ENDING: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }

function storage() {
  if (!supabase) throw new LocalError('files.notAvailable')
  return supabase.storage.from(BUCKET)
}

/**
 * A photo from a phone is larger than a paper needs, and it can contain the
 * place where it was taken. Drawing it again makes it smaller and leaves that out.
 */
async function redraw(photo: Blob): Promise<Blob> {
  const picture = await createImageBitmap(photo)
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(picture.width * scale)
  canvas.height = Math.round(picture.height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new LocalError('files.wrongType')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new LocalError('files.wrongType'))), 'image/jpeg', 0.85))
}

async function prepared(file: File): Promise<Blob> {
  if (file.type === 'application/pdf') return file
  if (!file.type.startsWith('image/')) throw new LocalError('files.wrongType')
  return redraw(file).catch(() => {
    throw new LocalError('files.wrongType')
  })
}

/** Both steps, or nothing: a file the list does not know is taken away again. */
export async function savePaperCopy(workerId: string, kind: FileKind, file: File): Promise<FilesHome> {
  const copy = await prepared(file)
  if (copy.size > MAX_BYTES) throw new LocalError('files.tooLarge')
  const path = `${workerId}/${crypto.randomUUID()}.${ENDING[copy.type]}`
  const { error } = await storage().upload(path, copy, { contentType: copy.type, upsert: false })
  if (error) throw new LocalError(/bucket not found/i.test(error.message) ? 'files.notAvailable' : 'files.uploadFailed')
  try {
    return await api.addFile({ path, kind })
  } catch (problem) {
    await storage().remove([path])
    throw problem
  }
}

/** Asks the backend first: it checks the permission and writes down when the copy was opened. */
export async function openPaperCopy(id: string): Promise<Blob> {
  const { path } = await api.openFile(id)
  const { data, error } = await storage().download(path)
  if (error) throw new LocalError('files.openFailed')
  return data
}

export async function removePaperCopy(id: string): Promise<void> {
  const { path } = await api.openFile(id)
  const { error } = await storage().remove([path])
  if (error) throw new LocalError('files.removeFailed')
  await api.removeFile(id)
}
