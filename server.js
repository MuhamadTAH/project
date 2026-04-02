'use strict';

require('dotenv').config();

const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const { z } = require('zod');

// ─── Env Guard ────────────────────────────────────────────────────────────────
// Fail fast at startup — never silently run without required secrets.

const FIRECRAWL_API_KEY = process.env.FIRECRAWL_API_KEY;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

if (!FIRECRAWL_API_KEY || !ANTHROPIC_API_KEY) {
  console.error(
    '[startup] FATAL: FIRECRAWL_API_KEY and ANTHROPIC_API_KEY must be set in .env'
  );
  process.exit(1);
}

// ─── Clients ──────────────────────────────────────────────────────────────────

const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

// ─── Express Setup ────────────────────────────────────────────────────────────

const app = express();
app.use(express.json());

// Catch body-parser SyntaxErrors to prevent HTML stack traces leaking to the client
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    console.error('[express.json] Syntax error in request body:', err.message);
    return res.status(400).json({ error: 'Malformed JSON payload.' });
  }
  next(err);
});

// ─── Validation Schema ────────────────────────────────────────────────────────

const blueprintSchema = z.object({
  targetUrl: z
    .string({ required_error: 'targetUrl is required.' })
    .url({ message: 'targetUrl must be a valid URL.' }),
});

// ─── Firecrawl Integration ────────────────────────────────────────────────────

/**
 * Scrapes a URL using the Firecrawl API and returns the raw markdown content.
 * @param {string} url - The validated target URL.
 * @returns {Promise<string>} Raw markdown content scraped from the page.
 */
async function scrapeUrl(url) {
  const response = await fetch('https://api.firecrawl.dev/v1/scrape', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${FIRECRAWL_API_KEY}`,
    },
    body: JSON.stringify({ url, formats: ['markdown'] }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `Firecrawl API error: ${response.status} ${response.statusText} — ${errorBody}`
    );
  }

  const data = await response.json();

  if (!data.success || !data.data?.markdown) {
    throw new Error('Firecrawl returned a successful response but contained no markdown content.');
  }

  return data.data.markdown;
}

// ─── Anthropic Integration ────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a professional web copywriter and UI architect. 
Your task is to analyze raw markdown content scraped from a business website and extract key branding information.

You MUST respond with ONLY a single, valid JSON object. No preamble, no explanation, no markdown code fences (no \`\`\`json), no trailing text — pure JSON only.

The JSON object must exactly match this schema:
{
  "brandColor": "#HEXCODE",
  "heroHeadline": "A compelling, short headline for the business (max 8 words)",
  "menuItems": ["Product or service 1", "Product or service 2", "Product or service 3"]
}

Rules:
- brandColor: Infer the most appropriate brand hex color from the content. If unclear, use a color that fits the industry.
- heroHeadline: Write a punchy, benefit-driven headline based on what the business does. Do not copy text verbatim.
- menuItems: List 2–5 key products or services offered. If the site has a menu, use it. Otherwise, infer from the content.
- If you cannot determine a value, make a reasonable professional inference. Never return null or empty strings.
- Your entire response must be parseable by JSON.parse(). Any deviation will cause a system failure.`;

/**
 * Sends scraped markdown to Claude 3.5 Sonnet and returns a parsed blueprint object.
 * @param {string} markdown - Raw scraped markdown from Firecrawl.
 * @returns {Promise<object>} Parsed brand blueprint JSON.
 */
async function analyzeWithClaude(markdown) {
  const message = await anthropic.messages.create({
    model: 'claude-3-haiku-20240307',
    max_tokens: 512,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: `Here is the website content to analyze:\n\n${markdown}`,
      },
    ],
  });

  const rawText = message.content[0]?.text;

  if (!rawText) {
    throw new Error('Claude returned an empty response.');
  }

  try {
    return JSON.parse(rawText.trim());
  } catch (parseErr) {
    // Log the raw Claude output server-side to help debug prompt issues.
    console.error('[analyzeWithClaude] JSON.parse failed. Raw Claude output:', rawText);
    throw new Error('Claude returned a response that could not be parsed as JSON.');
  }
}

// ─── Route ────────────────────────────────────────────────────────────────────

app.post('/api/generate-blueprint', async (req, res) => {
  // 1. Validate incoming payload — reject unknown fields.
  const parseResult = blueprintSchema.safeParse(req.body);

  if (!parseResult.success) {
    const errors = parseResult.error.flatten().fieldErrors;
    return res.status(400).json({ error: 'Invalid request payload.', details: errors });
  }

  const { targetUrl } = parseResult.data;

  try {
    // 2. Scrape the target URL via Firecrawl.
    console.log(`[blueprint] Scraping: ${targetUrl}`);
    const markdown = await scrapeUrl(targetUrl);
    console.log(`[blueprint] Scrape complete. Chars received: ${markdown.length}`);

    // 3. Analyze scraped content with Claude.
    console.log('[blueprint] Sending to Claude for analysis...');
    const blueprint = await analyzeWithClaude(markdown);
    console.log('[blueprint] Analysis complete.');

    // 4. Return the structured blueprint.
    return res.status(200).json(blueprint);
  } catch (err) {
    // Log full error server-side; never expose internals to the client.
    console.error('[/api/generate-blueprint] Unhandled error:', err);
    return res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ─── Boot ─────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`[server] Cinematic Sites API listening on port ${PORT}`);
});
