const languageCodePattern = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;

export const normalizeLanguageCode = (value) => {
  if (typeof value !== "string") return null;
  const language = value.trim();
  return language.length <= 20 && languageCodePattern.test(language) ? language.toLowerCase() : null;
};

export async function translateText(text, targetLanguage, {
  apiKey = process.env.GOOGLE_TRANSLATE_API_KEY,
  fetchImpl = fetch,
} = {}) {
  if (!apiKey) {
    const error = new Error("Comment translation is not configured");
    error.status = 503;
    throw error;
  }
  let response;
  try {
    response = await fetchImpl(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: text, target: targetLanguage, format: "text" }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    const error = new Error("Translation timed out or could not reach the provider");
    error.status = 503;
    throw error;
  }
  if (!response.ok) {
    const unsupported = response.status === 400;
    const error = new Error(unsupported ? "The selected language is not supported by the translation service" : "Translation service is unavailable");
    error.status = unsupported ? 400 : 503;
    throw error;
  }
  const payload = await response.json();
  const result = payload?.data?.translations?.[0];
  if (typeof result?.translatedText !== "string" || !result.translatedText.trim()) {
    const error = new Error("Translation service returned no translated text");
    error.status = 502;
    throw error;
  }
  return {
    text: result.translatedText,
    sourceLanguage: normalizeLanguageCode(result.detectedSourceLanguage) || null,
  };
}
