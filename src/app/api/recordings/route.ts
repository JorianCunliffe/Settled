import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { prisma } from '@/lib/prisma';
import { createSignedUploadUrl } from '@/lib/recording-storage';
import { z } from 'zod';
import { ok, err } from '@/types';

const schema = z.object({
  title: z.string().max(200).optional(),
});

export async function POST(req: NextRequest) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    // empty body is fine
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(err('Invalid request body'), { status: 400 });
  }

  const recording = await prisma.recording.create({
    data: {
      userId: user?.id ?? null,
      title: parsed.data.title ?? null,
      status: 'pending',
    },
  });

  const storageUserId = user?.id ?? 'anonymous';
  const { path, token, signedUrl } = await createSignedUploadUrl(storageUserId, recording.id);

  await prisma.recording.update({
    where: { id: recording.id },
    data: { storagePath: path },
  });

  return NextResponse.json(
    ok({
      id: recording.id,
      storagePath: path,
      uploadToken: token,
      uploadUrl: signedUrl,
    }),
  );
}
