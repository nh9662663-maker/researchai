exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  // Matches GEMINI_API_KEY (or APIKey if you named it that in Netlify)
  const apiKey = (process.env.GEMINI_API_KEY || process.env.APIKey || '').trim();
  if (!apiKey) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Missing GEMINI_API_KEY (or APIKey) on server' }),
    };
  }

  try {
    const body = JSON.parse(event.body || '{}');
    const query = String(body.query ?? '').trim();
    const sources = Array.isArray(body.sources) ? body.sources : [];

    if (!query || !sources.length) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Missing query or sources' }),
      };
    }

    const sourceText = sources
      .map((s, i) => `[${i + 1}] ${s.title}: ${s.summary}`)
      .join('\n');

    const prompt = `You are a technical documentation assistant for Computer Engineering students.
User query: "${query}"
Matching sources:
${sourceText}

Write a concise 2-3 sentence answer in English based ONLY on the provided sources.
Each "cite" must be an integer from 1 to ${sources.length} matching the source number above.
Return ONLY valid JSON matching this exact format (no markdown, no extra text):
{"sentences": [{"text": "Sentence text here.", "cite": 1}]}`;
  
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`;  encodeURIComponent(apiKey);
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });

    if (!response.ok) {
      const errDetail = await response.text();
      console.error('Gemini API error:', response.status, errDetail);
      return {
        statusCode: 502,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          error: `Gemini API error: ${response.status}`,
          detail: errDetail.slice(0, 300),
        }),
      };
    }

    const data = await response.json();
    const rawText = (data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
    const jsonText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const parsed = JSON.parse(jsonText);

    const sentences = (Array.isArray(parsed.sentences) ? parsed.sentences : [])
      .map((s) => ({
        text: typeof s?.text === 'string' ? s.text.trim() : '',
        cite: Number(s?.cite),
      }))
      .filter(
        (s) => s.text && Number.isInteger(s.cite) && s.cite >= 1 && s.cite <= sources.length
      );

    if (!sentences.length) {
      console.error('Invalid model JSON:', rawText);
      return {
        statusCode: 502,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          error: 'Invalid summary format from Gemini',
          raw: rawText.slice(0, 300),
        }),
      };
    }

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sentences }),
    };
  } catch (err) {
    console.error('Function error:', err);
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: err.message }),
    };
  }
};
