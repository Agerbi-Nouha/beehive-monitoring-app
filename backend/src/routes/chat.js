import express from 'express';
import Measurement from '../models/measurement.js';
import Event from '../models/event.js';
import Hive from '../models/hive.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

async function getHiveSnapshot(hiveId) {
  if (!hiveId) return null;
  const hive = await Hive.findOne({ hiveId }).lean();
  const last = await Measurement.findOne({ hiveId }).sort({ createdAt: -1 }).lean();
  const alerts = await Event.find({ hiveId, status: 'Active' }).sort({ createdAt: -1 }).limit(10).lean();
  return { hive, lastMeasurement: last, activeAlerts: alerts };
}

async function callOpenAI({ apiKey, model, messages }) {
  // Using Chat Completions API via fetch (works on Node 18+)
  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages,
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`OpenAI error: ${resp.status} ${errText}`);
  }

  const json = await resp.json();
  const text = json?.choices?.[0]?.message?.content;
  return text || 'Sorry, I could not generate a response.';
}

// POST /api/chat
router.post('/', requireAuth, async (req, res) => {
  try {
    const { message, context, hiveId, snapshot } = req.body || {};
    if (!message) return res.status(400).json({ message: 'message is required' });

    const userRole = req.user?.role || 'viewer';

    const apiKey = process.env.OPENAI_API_KEY;
    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

    const serverSnapshot = snapshot || (await getHiveSnapshot(hiveId));

    if (!apiKey) {
      // Fallback rule-based assistant (keeps UI working)
      const basic = `I can help with hive monitoring and beekeeping.\n\n- If you need AI answers, set OPENAI_API_KEY in backend .env.\n- Current role: ${userRole}.\n- Current page: ${context?.route || 'unknown'}.\n\nAsk about a specific hive (e.g., "Why is Hive_06 unhealthy?") and I will explain based on the available data.`;
      return res.json({ reply: basic, mode: 'fallback' });
    }

    const system = [
      `You are Hive Assistant for a beehive monitoring dashboard.`,
      `You must answer user questions clearly and safely.`,
      `Never invent sensor values. If a value is missing, say so.`,
      `User role: ${userRole}. Provide admin-only tips only if role=admin.`,
      `If user asks for actions, propose practical beekeeping guidance and app navigation steps.`,
    ].join(' ');

    const ctx = {
      route: context?.route,
      selectedHiveId: hiveId,
      pageContext: context,
      dataSnapshot: serverSnapshot,
    };

    const messages = [
      { role: 'system', content: system },
      { role: 'system', content: `Context JSON (may be incomplete):\n${JSON.stringify(ctx).slice(0, 12000)}` },
      { role: 'user', content: String(message) },
    ];

    const reply = await callOpenAI({ apiKey, model, messages });
    return res.json({ reply, mode: 'openai' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Chat error', error: String(err.message || err) });
  }
});

export default router;
