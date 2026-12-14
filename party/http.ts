/** Lets the game page, which is served from a different address, read these replies. */
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' }

export function json(data: unknown): Response {
  return Response.json(data, { headers: CORS_HEADERS })
}
