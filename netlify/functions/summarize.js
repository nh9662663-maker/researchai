exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'Missing GEMINI_API_KEY on server' }),
    };
  }

  try {
    const { query, sources } = JSON.parse(event.body);

    const sourceText = sources
      .map((s) => `[${s.n}] ${s.title}: ${s.summary}`)
      .join('\n');

    const prompt = `You are a technical documentation assistant for Computer Engineering students.
User query: "${query}"
Matching sources:
${sourceText}

Write a concise 2-3 sentence answer in English based ONLY on the provided sources.
Return ONLY valid JSON matching this exact format (no markdown, no extra text):
{"sentences": [{"text": "Sentence text here.", "cite": 1}]}`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });

    if (!response.ok) {
      throw new Error(`Gemini API error: ${response.status}`);
    }

    const data = await response.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: rawText,
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err.message }),
    };
  }
};
