import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { pipeline } from 'stream/promises';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const MODEL = 'gemini-4-hydrogen';

function formatAiErrorMessage(err: unknown): { message: string; statusCode: number; isAuthError: boolean } {
  if (err instanceof Error) {
    const raw = err.message;
    if (raw.includes('Gemini API key is not configured')) {
      return {
        message: raw,
        statusCode: 401,
        isAuthError: true,
      };
    }
    if (
      raw.includes('API key not valid') ||
      raw.includes('401') ||
      raw.includes('UNAUTHENTICATED') ||
      raw.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED')
    ) {
      return {
        message:
          'Gemini API key is invalid or not configured. Please select your API key in AI Studio under Settings > Secrets (or set GEMINI_API_KEY in your deployment environment).',
        statusCode: 401,
        isAuthError: true,
      };
    }
    if (raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
      return {
        message:
          'Gemini API access denied. Please verify your API key in AI Studio under Settings > Secrets.',
        statusCode: 403,
        isAuthError: true,
      };
    }
    if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
      return {
        message:
          'Gemini API rate limit reached. Please wait a moment or check your quota in Settings > Secrets.',
        statusCode: 429,
        isAuthError: false,
      };
    }
    try {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (parsed?.error?.message) {
          return { message: String(parsed.error.message), statusCode: 500, isAuthError: false };
        }
      }
    } catch {
      // ignore
    }
    return { message: raw, statusCode: 500, isAuthError: false };
  }
  return { message: 'Failed to process AI request.', statusCode: 500, isAuthError: false };
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.startsWith('__AISTUDIO_SECRET_')) {
    throw new Error(
      'Gemini API key is not configured. Please select your API key in AI Studio under Settings > Secrets (or set GEMINI_API_KEY in your deployment environment).'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}


interface UsagePayload {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

function extractUsageMetadata(
  usage?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    totalTokenCount?: number;
  } | null
): UsagePayload {
  const inputTokens = Math.max(0, Number(usage?.promptTokenCount ?? 0));
  const outputTokens = Math.max(0, Number(usage?.candidatesTokenCount ?? 0));
  const thinkingTokens = Math.max(0, Number(usage?.thoughtsTokenCount ?? 0));
  const rawTotal = Number(usage?.totalTokenCount ?? 0);
  const totalTokens = rawTotal > 0 ? rawTotal : inputTokens + outputTokens + thinkingTokens;
  return {
    inputTokens,
    outputTokens,
    thinkingTokens,
    totalTokens,
  };
}

function formatDurationClock(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface DefaultRulesInput {
  titlePrefix?: string;
  descriptionFooter?: string;
  alwaysIncludeTags?: string;
  autoMatchPlaylists?: boolean;
  autoTagShorts?: boolean;
  fallbackPlaylist?: string;
  madeForKids?: 'no' | 'ai';
}

interface VideoAnalyzeItemInput {
  id?: string;
  filename: string;
  durationSeconds: number;
  width: number;
  height: number;
  fileSizeBytes: number;
  isShort: boolean;
  framesBase64?: string[];
}

interface AnalyzeVideoBody extends VideoAnalyzeItemInput {
  folderName: string;
  existingPlaylists?: Array<{ id: string; title: string }>;
  defaultRules?: DefaultRulesInput;
}

interface AnalyzeBatchBody {
  folderName: string;
  videos: VideoAnalyzeItemInput[];
  existingPlaylists?: Array<{ id: string; title: string }>;
  defaultRules?: DefaultRulesInput;
}

interface RegenerateFieldBody {
  field: 'title' | 'description' | 'tags';
  filename: string;
  folderName: string;
  durationSeconds: number;
  isShort: boolean;
  currentTitle: string;
  currentDescription: string;
  currentTags: string[];
  contentTopic: string;
  defaultRules?: DefaultRulesInput;
}

interface PlanScheduleBody {
  videos: Array<{
    id: string;
    filename: string;
    title: string;
    durationSeconds: number;
    isShort: boolean;
    contentTopic: string;
    playlistName: string;
  }>;
  cadenceMode: 'ai' | 'fixed';
  fixedIntervalHours: number;
  defaultVisibility: 'scheduled' | 'unlisted' | 'private' | 'public';
  timezone: string;
  nowIso: string;
}

function normalizeAnalyzedItem(
  raw: Record<string, unknown>,
  video: VideoAnalyzeItemInput,
  rules: DefaultRulesInput,
  frameCount: number
) {
  let title = String(raw.title || video.filename.replace(/\.[^.]+$/, '')).trim();
  if (rules.titlePrefix?.trim() && !title.toLowerCase().startsWith(rules.titlePrefix.trim().toLowerCase())) {
    title = `${rules.titlePrefix.trim()} ${title}`;
  }
  if (video.isShort && rules.autoTagShorts !== false && !title.toLowerCase().includes('#shorts')) {
    if (title.length + 8 <= 100) {
      title = `${title} #Shorts`;
    }
  }
  if (title.length > 100) {
    title = title.slice(0, 97).trimEnd() + '...';
  }

  let description = String(raw.description || '').trim();
  if (rules.descriptionFooter?.trim() && !description.includes(rules.descriptionFooter.trim())) {
    description = description
      ? `${description}\n\n${rules.descriptionFooter.trim()}`
      : rules.descriptionFooter.trim();
  }

  const rawTags: string[] = Array.isArray(raw.tags)
    ? raw.tags.map((t: unknown) => String(t).replace(/^#/, '').trim()).filter(Boolean)
    : [];
  const extraTags = (rules.alwaysIncludeTags || '')
    .split(',')
    .map((t) => t.replace(/^#/, '').trim())
    .filter(Boolean);
  const mergedTags = Array.from(new Set([...rawTags, ...extraTags])).slice(0, 15);

  const madeForKids = rules.madeForKids === 'ai' ? Boolean(raw.madeForKids) : false;

  const defaultBadge =
    frameCount === 0
      ? 'Eco mode (0 frames)'
      : frameCount === 1
      ? '1 frame analyzed'
      : `${frameCount} frames analyzed`;

  return {
    id: video.id,
    title,
    description,
    tags: mergedTags,
    playlistName: String(raw.playlistName || '').trim(),
    isNewPlaylist: Boolean(raw.isNewPlaylist),
    categoryId: /^\d+$/.test(String(raw.categoryId || '')) ? String(raw.categoryId) : '22',
    madeForKids,
    contentTopic: String(raw.contentTopic || 'General').trim(),
    analysisBadge: String(raw.analysisBadge || defaultBadge),
    summaryLine: String(
      raw.summaryLine || `AI title, description, and ${mergedTags.length} tags generated`
    ),
  };
}

function buildSharedRulesBlock(
  folderName: string,
  existingPlaylists: Array<{ id: string; title: string }>,
  rules: DefaultRulesInput
): string {
  const playlistListText =
    existingPlaylists.length > 0
      ? existingPlaylists.map((p) => `- ${p.title}`).join('\n')
      : '(None)';

  return [
    `Source folder: ${folderName || 'Local Upload'}`,
    `Channel playlists:\n${playlistListText}`,
    `Rules:`,
    `- Title prefix: ${rules.titlePrefix?.trim() || 'NONE'}`,
    `- Description footer: ${rules.descriptionFooter?.trim() || 'NONE'}`,
    `- Always-include tags: ${rules.alwaysIncludeTags?.trim() || 'NONE'}`,
    `- Auto-match playlists: ${rules.autoMatchPlaylists !== false ? 'YES' : 'NO'}`,
    `- Auto-tag #Shorts (9:16 <=60s): ${rules.autoTagShorts !== false ? 'YES' : 'NO'}`,
    `- Fallback playlist: ${rules.fallbackPlaylist || 'ai-create'}`,
    `- Made for kids: ${rules.madeForKids === 'ai' ? 'AI decides' : 'false'}`,
    `Output rules: concise engaging title (<=100 chars, no file extensions/underscores), 1-2 paragraph description (include 00:00 chapters only if duration >= 60s), 8-12 lowercase SEO tags (no #), exact existing playlist match or clean proposed playlist when fallback=ai-create, official YouTube categoryId string ("22" Blogs, "28" Tech, "27" Education, "24" Entertainment, "26" Howto, "20" Gaming, "10" Music).`,
  ].join('\n');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));

  app.get('/api/health', (_req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    const aiConfigured = Boolean(apiKey && !apiKey.startsWith('__AISTUDIO_SECRET_'));
    res.json({ ok: true, aiConfigured });
  });

  // Bundled multi-video analysis: shares prompt instructions, rules, and channel playlists once per batch
  app.post('/api/ai/analyze-batch', async (req, res) => {
    try {
      const body = req.body as AnalyzeBatchBody;
      if (!body || !Array.isArray(body.videos) || body.videos.length === 0) {
        return res.status(400).json({ error: 'At least one video is required for batch analysis.' });
      }

      const ai = getAiClient();
      const existingPlaylists = Array.isArray(body.existingPlaylists) ? body.existingPlaylists : [];
      const rules = body.defaultRules ?? {};
      const videos = body.videos.slice(0, 10);

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      parts.push({
        text: [
          'You are a YouTube channel producer and SEO strategist. Generate ready-to-publish YouTube metadata for every video listed below.',
          buildSharedRulesBlock(body.folderName, existingPlaylists, rules),
          '',
          'VIDEOS TO ANALYZE:',
        ].join('\n'),
      });

      const frameCountById = new Map<string, number>();

      for (let i = 0; i < videos.length; i++) {
        const v = videos[i];
        const vidId = v.id || `vid-${i}`;
        const frames = Array.isArray(v.framesBase64) ? v.framesBase64.slice(0, 4) : [];
        frameCountById.set(vidId, frames.length);

        parts.push({
          text: `\n[Video ${i + 1}] id="${vidId}" | file="${v.filename}" | duration=${formatDurationClock(v.durationSeconds || 0)} (${Math.round(v.durationSeconds || 0)}s) | res=${v.width || 0}x${v.height || 0} | short=${v.isShort ? 'YES' : 'NO'} | frames=${frames.length}`,
        });

        for (const frame of frames) {
          const cleaned = frame.replace(/^data:image\/\w+;base64,/, '');
          if (cleaned.length > 0) {
            parts.push({
              inlineData: {
                mimeType: 'image/jpeg',
                data: cleaned,
              },
            });
          }
        }
      }

      parts.push({
        text: '\nReturn a JSON array with exactly one object per input video matching its exact id.',
      });

      const response = await ai.models.generateContent({
        model: MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                    playlistName: { type: Type.STRING },
                    isNewPlaylist: { type: Type.BOOLEAN },
                    categoryId: { type: Type.STRING },
                    madeForKids: { type: Type.BOOLEAN },
                    contentTopic: { type: Type.STRING },
                    analysisBadge: { type: Type.STRING },
                    summaryLine: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'title',
                    'description',
                    'tags',
                    'playlistName',
                    'isNewPlaylist',
                    'categoryId',
                    'madeForKids',
                    'contentTopic',
                    'analysisBadge',
                    'summaryLine',
                  ],
                },
              },
            },
            required: ['items'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const rawItems: Array<Record<string, unknown>> = Array.isArray(parsed.items) ? parsed.items : [];
      const byId = new Map(rawItems.map((item) => [String(item.id || ''), item]));

      const normalized = videos.map((v, idx) => {
        const vidId = v.id || `vid-${idx}`;
        const raw = byId.get(vidId) || rawItems[idx] || {};
        return normalizeAnalyzedItem(raw, { ...v, id: vidId }, rules, frameCountById.get(vidId) || 0);
      });

      return res.json({
        items: normalized,
        model: MODEL,
        usage: extractUsageMetadata(response.usageMetadata),
      });
    } catch (err: unknown) {
      console.error('Error in /api/ai/analyze-batch:', err);
      const { message, statusCode } = formatAiErrorMessage(err);
      return res.status(statusCode).json({ error: message });
    }
  });

  // Single-video analysis (used for full Regenerate AI)
  app.post('/api/ai/analyze-video', async (req, res) => {
    try {
      const body = req.body as AnalyzeVideoBody;
      if (!body || typeof body.filename !== 'string' || !body.filename.trim()) {
        return res.status(400).json({ error: 'A valid video filename is required.' });
      }

      const ai = getAiClient();
      const frames = Array.isArray(body.framesBase64) ? body.framesBase64.slice(0, 4) : [];
      const existingPlaylists = Array.isArray(body.existingPlaylists) ? body.existingPlaylists : [];
      const rules = body.defaultRules ?? {};

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      for (const frame of frames) {
        const cleaned = frame.replace(/^data:image\/\w+;base64,/, '');
        if (cleaned.length > 0) {
          parts.push({
            inlineData: {
              mimeType: 'image/jpeg',
              data: cleaned,
            },
          });
        }
      }

      parts.push({
        text: [
          'You are a YouTube channel producer and SEO strategist. Generate ready-to-publish YouTube metadata for this video.',
          `Filename: ${body.filename} | Duration: ${formatDurationClock(body.durationSeconds || 0)} (${Math.round(body.durationSeconds || 0)}s) | Resolution: ${body.width || 0}x${body.height || 0} | Short: ${body.isShort ? 'YES' : 'NO'} | Frames: ${frames.length}`,
          buildSharedRulesBlock(body.folderName, existingPlaylists, rules),
        ].join('\n'),
      });

      const response = await ai.models.generateContent({
        model: MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              playlistName: { type: Type.STRING },
              isNewPlaylist: { type: Type.BOOLEAN },
              categoryId: { type: Type.STRING },
              madeForKids: { type: Type.BOOLEAN },
              contentTopic: { type: Type.STRING },
              analysisBadge: { type: Type.STRING },
              summaryLine: { type: Type.STRING },
            },
            required: [
              'title',
              'description',
              'tags',
              'playlistName',
              'isNewPlaylist',
              'categoryId',
              'madeForKids',
              'contentTopic',
              'analysisBadge',
              'summaryLine',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      return res.json({
        ...normalizeAnalyzedItem(parsed, body, rules, frames.length),
        model: MODEL,
        usage: extractUsageMetadata(response.usageMetadata),
      });
    } catch (err: unknown) {
      console.error('Error in /api/ai/analyze-video:', err);
      const { message, statusCode } = formatAiErrorMessage(err);
      return res.status(statusCode).json({ error: message });
    }
  });

  // Lightweight text-only single-field regeneration (zero video frame tokens)
  app.post('/api/ai/regenerate-field', async (req, res) => {
    try {
      const body = req.body as RegenerateFieldBody;
      if (!body || !body.field || !['title', 'description', 'tags'].includes(body.field)) {
        return res.status(400).json({ error: 'Valid field (title, description, or tags) is required.' });
      }

      const ai = getAiClient();
      const rules = body.defaultRules ?? {};
      const durationClock = formatDurationClock(body.durationSeconds || 0);

      const context = [
        `Video filename: ${body.filename}`,
        `Folder: ${body.folderName || 'Local Upload'}`,
        `Topic: ${body.contentTopic || 'General'}`,
        `Duration: ${durationClock} | Short: ${body.isShort ? 'YES' : 'NO'}`,
        `Current title: ${body.currentTitle}`,
        body.field !== 'description' ? `Current description snippet: ${(body.currentDescription || '').slice(0, 220)}` : '',
        body.field === 'tags' ? `Current tags: ${(body.currentTags || []).join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      if (body.field === 'title') {
        const response = await ai.models.generateContent({
          model: MODEL,
          contents: `${context}\n\nWrite ONE fresh, higher-CTR YouTube title (<= 90 chars, no file extension). ${rules.titlePrefix?.trim() ? `Start with "${rules.titlePrefix.trim()}".` : ''} ${body.isShort && rules.autoTagShorts !== false ? 'Include #Shorts.' : ''} Avoid repeating the current title verbatim.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: { title: { type: Type.STRING } },
              required: ['title'],
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim());
        let title = String(parsed.title || body.currentTitle).trim();
        if (title.length > 100) title = title.slice(0, 97).trimEnd() + '...';
        return res.json({
          title,
          model: MODEL,
          usage: extractUsageMetadata(response.usageMetadata),
        });
      }

      if (body.field === 'description') {
        const response = await ai.models.generateContent({
          model: MODEL,
          contents: `${context}\n\nWrite a fresh, engaging 2-paragraph YouTube description${(body.durationSeconds || 0) >= 60 ? ' with realistic 00:00 chapter timestamps within the duration' : ''}.${rules.descriptionFooter?.trim() ? ` Append this footer verbatim at the bottom: ${rules.descriptionFooter.trim()}` : ''}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: { description: { type: Type.STRING } },
              required: ['description'],
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim());
        let description = String(parsed.description || body.currentDescription).trim();
        if (rules.descriptionFooter?.trim() && !description.includes(rules.descriptionFooter.trim())) {
          description = `${description}\n\n${rules.descriptionFooter.trim()}`;
        }
        return res.json({
          description,
          model: MODEL,
          usage: extractUsageMetadata(response.usageMetadata),
        });
      }

      // field === 'tags'
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: `${context}\n\nGenerate 10 fresh, high-intent lowercase YouTube search tags (no # symbols).${rules.alwaysIncludeTags?.trim() ? ` Always include: ${rules.alwaysIncludeTags.trim()}.` : ''}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tags: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['tags'],
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '{}').trim());
      const rawTags: string[] = Array.isArray(parsed.tags)
        ? parsed.tags.map((t: unknown) => String(t).replace(/^#/, '').trim()).filter(Boolean)
        : [];
      const extraTags = (rules.alwaysIncludeTags || '')
        .split(',')
        .map((t) => t.replace(/^#/, '').trim())
        .filter(Boolean);
      const tags = Array.from(new Set([...rawTags, ...extraTags])).slice(0, 15);
      return res.json({
        tags,
        model: MODEL,
        usage: extractUsageMetadata(response.usageMetadata),
      });
    } catch (err: unknown) {
      console.error('Error in /api/ai/regenerate-field:', err);
      const { message, statusCode } = formatAiErrorMessage(err);
      return res.status(statusCode).json({ error: message });
    }
  });

  // Batch schedule planning: zero AI calls when cadenceMode === 'fixed'
  app.post('/api/ai/plan-schedule', async (req, res) => {
    try {
      const body = req.body as PlanScheduleBody;
      if (!body || !Array.isArray(body.videos) || body.videos.length === 0) {
        return res.status(400).json({ error: 'At least one video is required to plan a schedule.' });
      }

      const now = new Date(body.nowIso || Date.now());
      const safeNowMs = Number.isNaN(now.getTime()) ? Date.now() : now.getTime();
      const timezone = body.timezone || 'UTC';

      // Zero-AI deterministic path for Fixed Interval mode
      if (body.cadenceMode === 'fixed') {
        const hours = Math.max(1, Number(body.fixedIntervalHours) || 2);
        const base = new Date(safeNowMs + 30 * 60 * 1000);
        if (base.getMinutes() > 0 && base.getMinutes() <= 30) {
          base.setMinutes(30, 0, 0);
        } else if (base.getMinutes() > 30) {
          base.setHours(base.getHours() + 1, 0, 0, 0);
        } else {
          base.setSeconds(0, 0);
        }

        const slots = body.videos.map((v, idx) => {
          const slotDate = new Date(base.getTime() + idx * hours * 60 * 60 * 1000);
          let displaySlot: string;
          try {
            const formatted = new Intl.DateTimeFormat('en-US', {
              timeZone: timezone,
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            }).format(slotDate);
            displaySlot = idx === 0 ? formatted : `${formatted} (+${hours}h)`;
          } catch {
            displaySlot = slotDate.toUTCString().slice(0, 22);
          }
          return {
            id: v.id,
            orderIndex: idx,
            publishAtIso: slotDate.toISOString(),
            displaySlot,
          };
        });

        return res.json({
          cadenceSummary: hours === 24 ? 'Daily fixed (0 AI)' : `${hours}h fixed (0 AI)`,
          rationale: `Scheduled every ${hours} hour${hours === 1 ? '' : 's'} deterministically — zero AI tokens used.`,
          slots,
          model: 'local',
          usage: { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 },
        });
      }

      const ai = getAiClient();
      const videoListText = body.videos
        .map(
          (v, idx) =>
            `${idx + 1}. id="${v.id}" | title="${v.title}" | ${Math.round(v.durationSeconds)}s | short=${v.isShort} | topic="${v.contentTopic}"`
        )
        .join('\n');

      const prompt = [
        'YouTube release scheduler. Order videos intelligently (flagship first, interleave Shorts) and assign future publishAtIso timestamps.',
        `Now UTC: ${new Date(safeNowMs).toISOString()} | Timezone: ${timezone} | Visibility: ${body.defaultVisibility}`,
        'Every publishAtIso must be >= 30 min after Now UTC, spaced 2-4h apart during active daytime/evening local hours (9AM-9PM, shifting overnight to next morning).',
        videoListText,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              cadenceSummary: { type: Type.STRING },
              rationale: { type: Type.STRING },
              slots: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    orderIndex: { type: Type.INTEGER },
                    publishAtIso: { type: Type.STRING },
                    displaySlot: { type: Type.STRING },
                  },
                  required: ['id', 'orderIndex', 'publishAtIso', 'displaySlot'],
                },
              },
            },
            required: ['cadenceSummary', 'rationale', 'slots'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const rawSlots: Array<{ id: string; orderIndex: number; publishAtIso: string; displaySlot: string }> =
        Array.isArray(parsed.slots) ? parsed.slots : [];

      const minFutureMs = safeNowMs + 25 * 60 * 1000;
      const intervalMs = Math.max(1, body.fixedIntervalHours || 2) * 60 * 60 * 1000;
      const slotMap = new Map(rawSlots.map((s) => [s.id, s]));

      const normalizedSlots = body.videos.map((video, idx) => {
        const candidate = slotMap.get(video.id);
        let ts = candidate ? Date.parse(candidate.publishAtIso) : NaN;
        if (Number.isNaN(ts) || ts < minFutureMs) {
          ts = safeNowMs + (idx + 1) * intervalMs;
        }
        const dateObj = new Date(ts);
        let displaySlot = candidate?.displaySlot?.trim();
        if (!displaySlot) {
          try {
            displaySlot = new Intl.DateTimeFormat('en-US', {
              timeZone: timezone,
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            }).format(dateObj);
          } catch {
            displaySlot = dateObj.toUTCString().slice(0, 22);
          }
        }
        return {
          id: video.id,
          orderIndex: typeof candidate?.orderIndex === 'number' ? candidate.orderIndex : idx,
          publishAtIso: dateObj.toISOString(),
          displaySlot,
        };
      });

      normalizedSlots.sort((a, b) => a.orderIndex - b.orderIndex);

      return res.json({
        cadenceSummary: String(parsed.cadenceSummary || '').trim() || 'AI smart cadence',
        rationale: String(parsed.rationale || 'Spaced across high-retention publishing windows.').trim(),
        slots: normalizedSlots,
        model: MODEL,
        usage: extractUsageMetadata(response.usageMetadata),
      });
    } catch (err: unknown) {
      console.error('Error in /api/ai/plan-schedule:', err);
      const { message, statusCode } = formatAiErrorMessage(err);
      return res.status(statusCode).json({ error: message });
    }
  });

  // Opt-in AI boundary-frame inspection to detect intro ads/slates or outro watermarks
  app.post('/api/ai/detect-trim', async (req, res) => {
    try {
      const body = req.body as {
        filename?: string;
        durationSeconds?: number;
        samples?: Array<{
          position: 'start' | 'end';
          secondsFromEdge: number;
          timestampSeconds: number;
          dataUrl: string;
        }>;
      };

      const samples = Array.isArray(body?.samples) ? body.samples.slice(0, 10) : [];
      if (samples.length === 0) {
        return res.status(400).json({ error: 'No boundary frames provided for intro/outro detection.' });
      }

      const durationSeconds = Math.max(0, Number(body.durationSeconds) || 0);
      const ai = getAiClient();

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      parts.push({
        text: [
          'You are a video editor inspecting start and end boundary frames of a video to detect unwanted intro ads, countdown slates, sponsor bumpers, or outro editor watermarks (such as CapCut, Filmora, InShot, Canva, or generic black/logo end cards).',
          `Filename: ${body.filename || 'video.mp4'} | Total duration: ${durationSeconds.toFixed(1)}s`,
          'Only recommend trimming seconds where an obvious bumper, ad, slate, or watermark end-card appears. If real content starts immediately or ends cleanly, return 0 for that edge.',
          'Never recommend trimming more than 35% of the video from either side.',
        ].join('\n'),
      });

      for (const sample of samples) {
        const cleaned = String(sample.dataUrl || '').replace(/^data:image\/\w+;base64,/, '');
        if (!cleaned) continue;
        parts.push({
          text:
            sample.position === 'start'
              ? `START frame at +${sample.secondsFromEdge}s from beginning (t=${sample.timestampSeconds.toFixed(1)}s):`
              : `END frame at -${sample.secondsFromEdge}s before end (t=${sample.timestampSeconds.toFixed(1)}s):`,
        });
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: cleaned,
          },
        });
      }

      parts.push({
        text: 'Return JSON with trimStartSeconds (number >= 0), trimEndSeconds (number >= 0), and a concise 1-sentence reason.',
      });

      const response = await ai.models.generateContent({
        model: MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              trimStartSeconds: { type: Type.NUMBER },
              trimEndSeconds: { type: Type.NUMBER },
              reason: { type: Type.STRING },
            },
            required: ['trimStartSeconds', 'trimEndSeconds', 'reason'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const maxEdge = durationSeconds > 4 ? Math.max(0, Math.floor(durationSeconds * 0.35)) : 0;
      const trimStartSeconds = Math.min(
        maxEdge,
        Math.max(0, Math.round((Number(parsed.trimStartSeconds) || 0) * 2) / 2)
      );
      const trimEndSeconds = Math.min(
        maxEdge,
        Math.max(0, Math.round((Number(parsed.trimEndSeconds) || 0) * 2) / 2)
      );

      return res.json({
        trimStartSeconds,
        trimEndSeconds,
        reason:
          String(parsed.reason || '').trim() ||
          (trimStartSeconds === 0 && trimEndSeconds === 0
            ? 'No intro ad or outro watermark detected.'
            : `Suggested trimming ${trimStartSeconds}s from start and ${trimEndSeconds}s from end.`),
        model: MODEL,
        usage: extractUsageMetadata(response.usageMetadata),
      });
    } catch (err: unknown) {
      console.error('Error in /api/ai/detect-trim:', err);
      const { message, statusCode } = formatAiErrorMessage(err);
      return res.status(statusCode).json({ error: message });
    }
  });

  // Zero-AI native FFmpeg intro/outro video trimmer (Fast lossless stream copy or Exact frame-accurate cut)
  const ALLOWED_VIDEO_EXTS = new Set(['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi']);

  function probeVideoDuration(filePath: string): Promise<number> {
    return new Promise((resolve) => {
      const proc = spawn('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ]);
      let out = '';
      proc.stdout.on('data', (chunk) => {
        out += chunk.toString();
      });
      proc.on('close', () => {
        const val = parseFloat(out.trim());
        resolve(Number.isFinite(val) && val > 0 ? val : 0);
      });
      proc.on('error', () => resolve(0));
    });
  }

  function runFfmpegTrim(args: string[], onRegisterKill?: (killFn: () => void) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = spawn('ffmpeg', args);
      onRegisterKill?.(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      });
      let stderr = '';
      proc.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
        if (stderr.length > 4000) stderr = stderr.slice(-4000);
      });
      proc.on('error', (err) => reject(err));
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg trim failed (exit ${code}): ${stderr.split('\n').slice(-3).join(' ')}`));
      });
    });
  }

  app.post('/api/video/trim', async (req, res) => {
    const rawStart = Number(req.query.start ?? 0);
    const rawEnd = Number(req.query.end ?? 0);
    const mode = req.query.mode === 'exact' ? 'exact' : 'fast';
    const rawExt = String(req.query.ext || 'mp4')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const safeExt = ALLOWED_VIDEO_EXTS.has(rawExt) ? rawExt : 'mp4';

    if (!Number.isFinite(rawStart) || rawStart < 0 || !Number.isFinite(rawEnd) || rawEnd < 0) {
      return res.status(400).json({ error: 'Trim start and end seconds must be non-negative numbers.' });
    }

    const jobId = crypto.randomUUID();
    const tmpIn = path.join(os.tmpdir(), `autotube-in-${jobId}.${safeExt}`);
    const tmpOut = path.join(os.tmpdir(), `autotube-out-${jobId}.mp4`);

    const cleanup = () => {
      fs.promises.unlink(tmpIn).catch(() => {});
      fs.promises.unlink(tmpOut).catch(() => {});
    };

    try {
      await pipeline(req, fs.createWriteStream(tmpIn));

      const stat = await fs.promises.stat(tmpIn);
      if (stat.size === 0) {
        cleanup();
        return res.status(400).json({ error: 'Received empty video payload.' });
      }

      const probedDuration = await probeVideoDuration(tmpIn);
      const fallbackDuration = Number(req.query.duration ?? 0);
      const totalDuration = probedDuration > 0 ? probedDuration : fallbackDuration;

      // Safe guardrails: always preserve at least 1.5s of content
      let safeStart = rawStart;
      let keepDuration: number | null = null;

      if (totalDuration > 0) {
        const minRemain = Math.min(1.5, totalDuration);
        const maxTrim = Math.max(0, totalDuration - minRemain);
        safeStart = Math.min(rawStart, maxTrim);
        const safeEnd = Math.min(rawEnd, Math.max(0, maxTrim - safeStart));
        keepDuration = Math.max(minRemain, totalDuration - safeStart - safeEnd);
      }

      const buildArgs = (cutMode: 'fast' | 'exact'): string[] => {
        const args = ['-y'];
        if (safeStart > 0) {
          args.push('-ss', safeStart.toFixed(3));
        }
        args.push('-i', tmpIn);
        if (keepDuration !== null && keepDuration > 0) {
          args.push('-t', keepDuration.toFixed(3));
        }
        if (cutMode === 'fast') {
          args.push('-c', 'copy', '-movflags', '+faststart', tmpOut);
        } else {
          args.push(
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '20',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-movflags',
            '+faststart',
            tmpOut
          );
        }
        return args;
      };

      let aborted = false;
      let killActiveProc: (() => void) | null = null;
      const onClientClose = () => {
        if (!res.writableEnded) {
          aborted = true;
          killActiveProc?.();
          cleanup();
        }
      };
      req.on('aborted', onClientClose);
      res.on('close', onClientClose);

      try {
        await runFfmpegTrim(buildArgs(mode), (killFn) => {
          killActiveProc = killFn;
        });
      } catch (fastErr) {
        if (aborted) return;
        if (mode === 'fast') {
          // Some containers/codecs cannot stream-copy directly into MP4; seamlessly fall back to exact re-encode
          await runFfmpegTrim(buildArgs('exact'), (killFn) => {
            killActiveProc = killFn;
          });
        } else {
          throw fastErr;
        }
      }
      if (aborted) return;

      const outStat = await fs.promises.stat(tmpOut);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', String(outStat.size));
      if (keepDuration !== null) {
        res.setHeader('X-Trimmed-Duration', keepDuration.toFixed(2));
      }

      const readStream = fs.createReadStream(tmpOut);
      readStream.on('close', cleanup);
      readStream.on('error', () => {
        cleanup();
        if (!res.headersSent) res.status(500).end();
      });
      readStream.pipe(res);
    } catch (err: unknown) {
      cleanup();
      console.error('Error in /api/video/trim:', err);
      const message = err instanceof Error ? err.message : 'Failed to trim video file.';
      if (!res.headersSent) {
        return res.status(500).json({ error: message });
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AutoTube Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AutoTube Studio server:', err);
  process.exit(1);
});
