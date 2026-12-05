async function apiRequest(url, method = "GET", body = null) {const options = {method, headers: { "Content-Type": "application/json" }};

    if (body !== null) {options.body = JSON.stringify(body);}

    const response = await fetch(url, options);
    const contentType = response.headers.get("content-type") || "";

    if (!contentType.includes("application/json")) {throw new Error(`Server mengembalikan respons non-JSON (Status ${response.status}). Pastikan server.py berjalan.`);}

    const data = await response.json();
    if (!response.ok || data.status === "error") {throw new Error(data.message || `Request gagal (${response.status})`); }
    return data;
}

const getMatchState = () => apiRequest("/api/state", "GET");
const adminLogin = (password) => apiRequest("/api/login", "POST", { password });
const adminLogout = () => apiRequest("/api/logout", "POST");
const saveTeamNames = (teamA, teamB) => apiRequest("/api/teams", "POST", { teamA, teamB });
const startMatch = () => apiRequest("/api/match/start", "POST");
const pauseMatch = () => apiRequest("/api/match/pause", "POST");
const newMatch = () => apiRequest("/api/match/new", "POST");
const addStat = (team, stat, detail = "") => apiRequest("/api/stat", "POST", { team, stat, detail });
const undoMatchStat = (team, stat = null) => apiRequest("/api/undo", "POST", { team, stat });
const getMatchHistory = () => apiRequest("/api/history", "GET");
const loadSavedMatchToDashboard = (id) => apiRequest("/api/history/load", "POST", { id });
const deleteMatchHistoryItem = (id) => apiRequest(`/api/history/${id}`, "DELETE");
const clearMatchHistory = () => apiRequest("/api/history/clear", "DELETE");
const apiUndoSpecificStat = (team, stat) => undoMatchStat(team, stat);
const getAksimayaSetup = () => apiRequest("/api/setup/config", "GET");
const syncAksimayaSetup = (payload) => apiRequest("/api/setup/sync", "POST", payload);
const updateAksimayaHalf = (current_half) => apiRequest("/api/setup/half", "POST", { current_half });
