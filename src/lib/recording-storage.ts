import { createClient } from '@supabase/supabase-js';

const BUCKET = 'recordings';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

async function ensureBucket() {
  const supabase = adminClient();
  const { data: buckets } = await supabase.storage.listBuckets();
  if (!buckets?.find((b) => b.name === BUCKET)) {
    await supabase.storage.createBucket(BUCKET, {
      public: false,
      fileSizeLimit: 524288000, // 500 MB
      allowedMimeTypes: ['video/webm', 'video/mp4'],
    });
  }
}

export async function createSignedUploadUrl(userId: string, recordingId: string) {
  await ensureBucket();
  const supabase = adminClient();
  const path = `${userId}/${recordingId}.webm`;
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUploadUrl(path, { upsert: true });
  if (error) throw new Error(error.message);
  return { path, token: data.token, signedUrl: data.signedUrl };
}

export async function createShareUrl(storagePath: string): Promise<string> {
  const supabase = adminClient();
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, 365 * 24 * 60 * 60); // 1 year
  if (error) throw new Error(error.message);
  return data.signedUrl;
}
