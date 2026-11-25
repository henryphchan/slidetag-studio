// Prompt -> slide code, with the user's own Anthropic API key (kept in this browser only).
import Anthropic from 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.7.0/+esm';

export const MODELS = [
  { id: 'claude-opus-5-5', name: 'Opus 5.5 (best)' },
  { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5 (cheaper)' },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5 (cheapest)' },
];

// Stable, so it caches across requests. Per-request facts go in the user turn.
const SYSTEM = `You design slides for a Kodak SlideTag: a 1.54-inch, 240x240 px colour e-ink keychain with exactly six inks:
black, white, yellow, red, blue, green. Write the drawing code for ONE slide.

Your code is the body of: async function (art, ink, W, H, INK, FONTS, data, AREA) { ... }
It runs in a Web Worker with two 240x240 OffscreenCanvas 2D contexts:
- art: full-colour artwork (gradients, photos, shading, rendered scenes). It is afterwards error-diffusion dithered into
  the six inks, so any colour is allowed: mixes like orange, pink, purple, sky blue appear as fine dot patterns.
- ink: crisp layer drawn on top. Every pixel you paint here with alpha >= 0.5 snaps to the nearest ink, no dithering.
  Use it for ALL text, outlines, line art and flat shapes, using INK.black / INK.white / INK.yellow / INK.red / INK.blue / INK.green.
- W = H = 240. AREA = { top, bottom, height }: when the app adds its film frame, y < AREA.top and y >= AREA.bottom are
  covered by sprocket holes and the label, so keep everything that matters between AREA.top and AREA.bottom.
- FONTS: CSS font-family stacks - FONTS.display (Futura Condensed ExtraBold), FONTS.bold (Futura Bold), FONTS.din (DIN Condensed),
  FONTS.serif (Didot), FONTS.mono (Menlo). Use e.g. ink.font = '800 40px ' + FONTS.display. Text under 9px is unreadable.
- data: facts for the chosen day (date, dateLabel, weekday, label, owner, place, prayer {fajr, sunrise, dhuhr, asr, maghrib, isha,
  hijri}, weather {max, min, summary, rain, wind, sunrise, sunset, daylightHours, pressure, hourly[]}, photo (ImageBitmap or null),
  slot, total). Any of prayer, weather, photo can be null: handle that. Use these real values; never invent dates, times or numbers.
- return { caption: '...' }: a short caption (max ~40 characters) printed on the film edge.

Hard limits of the panel, design for them:
- Each slide must compress into about 19 KB. The tag stores run-length-encoded rows, so large flat areas are cheap and noise is
  expensive. Dithered gradients and photos are fine in moderation (the app trades detail for size automatically), but avoid
  full-frame random noise, per-pixel jitter or fine 1-2 px stripes across the whole slide.
- 240 px is small: bold shapes, big type, strong contrast. Pure white and black are the brightest and darkest the panel can do.
- You can compute: ray tracing, fractals, physics, procedural patterns, optical illusions and isometric scenes all work well -
  loop over pixels with ImageData if needed (keep it under ~2 s). No network access, no external images, no DOM.

Style unless the request says otherwise: confident, crafted, retro photographic (Kodak/Kodachrome era print design: sunbursts,
condensed type, film edges, screen-print flat colour, halftones), grown-up rather than cute. No emoji, no Comic-style fonts.

Reply with a single \`\`\`js code block containing only the function body, then nothing else.`;

function extractCode(text) {
  const m = text.match(/```(?:js|javascript)?\s*\n([\s\S]*?)```/);
  return (m ? m[1] : text).trim();
}

const summary = (data) => JSON.stringify({ ...data, photo: data.photo ? '[photo provided]' : null,
  weather: data.weather && { ...data.weather, hourly: data.weather.hourly.filter((h) => h.hour % 3 === 0) } });

/**
 * prompt: what the user wants. currentCode: the slot's existing code (to remix), or null.
 * Returns { code, usage }. Throws Error with a readable message.
 */
export async function writeSlide({ apiKey, model, effort, style, prompt, currentCode, data, onText }) {
  if (!apiKey) throw new Error('Add your Anthropic API key in Settings first.');
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const parts = [`Facts for this slide (JSON): ${summary(data)}`];
  if (style) parts.push(`House style notes from the owner: ${style}`);
  if (currentCode) parts.push(`The slide currently has this code. Change it as asked, keep what is not mentioned:\n\`\`\`js\n${currentCode}\n\`\`\``);
  parts.push(`Request: ${prompt}`);
  const params = {
    model, max_tokens: 32000,
    thinking: { type: 'adaptive' },
    output_config: { effort: effort || 'medium' },
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: parts.join('\n\n') }],
  };
  // Server-side refusal fallback where the model supports it (not Haiku).
  if (model !== 'claude-haiku-5-5') { params.betas = ['server-side-fallback-2026-07-01']; params.fallbacks = 'default'; }
  let msg;
  try {
    const stream = client.beta.messages.stream(params);
    if (onText) stream.on('text', (t) => onText(t));
    msg = await stream.finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('That API key was rejected. Check it in Settings.');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Rate limited by the API. Wait a moment and try again.');
    if (e instanceof Anthropic.APIError) throw new Error(`API error ${e.status}: ${e.message}`);
    throw new Error(`Could not reach Claude: ${e.message}`);
  }
  if (msg.stop_reason === 'refusal') throw new Error(`Claude declined this one${msg.stop_details?.explanation ? `: ${msg.stop_details.explanation}` : '.'}`);
  if (msg.stop_reason === 'max_tokens') throw new Error('The answer was cut off. Try a simpler request.');
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const code = extractCode(text);
  if (!code) throw new Error('Claude did not return any code. Try rephrasing.');
  return { code, usage: msg.usage, model: msg.model };
}
