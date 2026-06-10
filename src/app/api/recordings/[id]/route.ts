import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createShareUrl } from '@/lib/recording-storage';
import { z } from 'zod';
import { ok, err } from '@/types';

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } },
) {
  const recording = await prisma.recording.findUnique({ where: { id: params.id } });
  if (!recording) {
    return NextResponse.json(err('Recording not found'), { status: 404 });
  }
  return NextResponse.json(
    ok({
      id: recording.id,
      title: recording.title,
      status: recording.status,
      shareUrl: recording.shareUrl,
      durationMs: recording.durationMs,
      createdAt: recording.createdAt,
    }),
  );
}

const patchSchema = z.object({
  durationMs: z.number().int().positive().optional(),
  status: z.enum(['complete', 'failed']),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const recording = await prisma.recording.findUnique({ where: { id: params.id } });
  if (!recording) {
    return NextResponse.json(err('Recording not found'), { status: 404 });
  }

  const parsed = patchSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(err('Invalid request body'), { status: 400 });
  }

  let shareUrl = recording.shareUrl;
  if (parsed.data.status === 'complete' && recording.storagePath) {
    shareUrl = await createShareUrl(recording.storagePath);
  }

  const updated = await prisma.recording.update({
    where: { id: recording.id },
    data: {
      status: parsed.data.status,
      durationMs: parsed.data.durationMs ?? recording.durationMs,
      shareUrl,
    },
  });

  return NextResponse.json(
    ok({
      id: updated.id,
      shareUrl: updated.shareUrl,
      status: updated.status,
      durationMs: updated.durationMs,
    }),
  );
}
