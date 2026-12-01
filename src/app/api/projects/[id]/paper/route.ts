import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { normalizePaperMarks } from '@/lib/project-utils';
import { isPrismaError } from '@/lib/project-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const paper = await request.json();

    if (!paper || typeof paper !== 'object' || Array.isArray(paper)) {
      return NextResponse.json({ error: 'Invalid paper payload.' }, { status: 400 });
    }

    const existing = await prisma.project.findFirst({
      where: { id, userId: session.user.id },
      include: { paper: { select: { data: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
    }

    const payload = paper as Record<string, unknown>;
    const existingPaperData =
      existing.paper?.data &&
      typeof existing.paper.data === 'object' &&
      !Array.isArray(existing.paper.data)
        ? (existing.paper.data as Record<string, unknown>)
        : null;
    // Older editor tabs do not send layout settings. Preserve the saved settings
    // instead of letting their autosave erase the user's font/spacing choices.
    const payloadWithSettings =
      payload.settings === undefined && existingPaperData?.settings !== undefined
        ? { ...payload, settings: existingPaperData.settings }
        : payload;
    const normalizedPaper = normalizePaperMarks(payloadWithSettings);
    const name =
      typeof payload.examTitle === 'string' && payload.examTitle.trim()
        ? payload.examTitle
        : existing.name;
    const subject =
      typeof payload.subject === 'string' && payload.subject.trim()
        ? payload.subject
        : existing.subject;
    const classLevel =
      typeof payload.grade === 'string' && payload.grade.trim()
        ? payload.grade
        : existing.classLevel;

    await prisma.$transaction([
      prisma.project.update({
        where: { id },
        data: { name, subject, classLevel },
      }),
      prisma.paper.upsert({
        where: { projectId: id },
        create: { projectId: id, data: normalizedPaper as Prisma.InputJsonValue },
        update: { data: normalizedPaper as Prisma.InputJsonValue },
      }),
    ]);

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (isPrismaError(error, 'P2003') || isPrismaError(error, 'P2025')) {
      return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
    }
    console.error('Failed to save paper', error);
    return NextResponse.json({ error: 'Failed to save paper.' }, { status: 500 });
  }
}
