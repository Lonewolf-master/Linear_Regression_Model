const BASE = import.meta.env.VITE_API_URL ?? "";

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${BASE}${path}`, {
      headers: { "content-type": "application/json" },
      ...options
    });
  } catch {
    throw new Error(
      "Could not reach the prediction API. Is the backend running on port 4000?"
    );
  }

  const text = await response.text();
  const body = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const error = new Error(body?.message || `Request failed (${response.status}).`);
    error.details = body?.details;
    error.code = body?.error;
    throw error;
  }
  return body;
}

export function getSchema() {
  return request("/api/schema");
}

export function predict(student) {
  return request("/api/predict", {
    method: "POST",
    body: JSON.stringify({ student })
  });
}

export function predictBatch(students) {
  return request("/api/predict/batch", {
    method: "POST",
    body: JSON.stringify({ students })
  });
}

export function getTemplate() {
  return request("/api/template");
}
