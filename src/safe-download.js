/**
 * Reads an HTTP response with a hard byte ceiling.
 * The limit is enforced while streaming, not only after buffering the body.
 */
export async function readResponseBuffer(response, maxBytes) {
  const limit = Number(maxBytes);
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new TypeError('maxBytes precisa ser um inteiro positivo.');
  }

  const declaredLength = Number(response?.headers?.get?.('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > limit) {
    throw new RangeError('A resposta excede o limite de ' + limit + ' bytes.');
  }

  if (!response?.body?.getReader) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > limit) {
      throw new RangeError('A resposta excede o limite de ' + limit + ' bytes.');
    }
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      total += chunk.length;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        throw new RangeError('A resposta excede o limite de ' + limit + ' bytes.');
      }
      chunks.push(chunk);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }

  return Buffer.concat(chunks, total);
}
