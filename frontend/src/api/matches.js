import apiClient from "./client.js";

export async function fetchMatches() {
  const { data } = await apiClient.get("/matches");
  return data;
}

export async function fetchMatchBalls(matchId, since = 0) {
  const { data } = await apiClient.get(`/matches/${encodeURIComponent(matchId)}/balls`, {
    params: { since },
  });
  return data;
}

export async function fetchLeaderboard(matchId) {
  const { data } = await apiClient.get(
    `/matches/${encodeURIComponent(matchId)}/leaderboard`
  );
  return data;
}

export async function submitOverPrediction(matchId, { innings, over, bucket }) {
  const { data } = await apiClient.post(
    `/matches/${encodeURIComponent(matchId)}/predictions`,
    { innings, over, bucket }
  );
  return data;
}

export async function fetchChatHistory(matchId, limit = 60) {
  const { data } = await apiClient.get(
    `/matches/${encodeURIComponent(matchId)}/chat`,
    { params: { limit } }
  );
  return data;
}

export async function sendChatMessage(matchId, text) {
  const { data } = await apiClient.post(
    `/matches/${encodeURIComponent(matchId)}/chat`,
    { text }
  );
  return data;
}

export async function askMatchQuestion(matchId, question) {
  const { data } = await apiClient.post(
    `/matches/${encodeURIComponent(matchId)}/ask`,
    { question },
    { timeout: 20000 }
  );
  return data;
}

export async function fetchSimulatorStatus(matchId) {
  const { data } = await apiClient.get(
    `/matches/${encodeURIComponent(matchId)}/simulator`
  );
  return data;
}

export async function triggerMatchSimulation(matchId) {
  const { data } = await apiClient.post(
    `/matches/${encodeURIComponent(matchId)}/simulate`
  );
  return data;
}

export function getTeamAbbreviation(name = "") {
  const clean = name.trim();
  if (!clean) return "TM";
  const words = clean.split(/\s+/);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 3).toUpperCase();
}
