// ==========================================
// FOOTBALL MATCH COUNTER (APP.JS)
// ==========================================
const statNames = { total_shots: "Total Shots", shot_on: "Shots on Target", shot_off: "Shots off Target", shot_block: "Blocked Shots", shot_accuracy: "Shots Accuracy", pass_success: "Pass Completed", pass_failed: "Pass Failed", pass_accuracy: "Pass Accuracy", save: "Keeper Saves", clearance: "Clearances", interception: "Interceptions", corner: "Corners", offside: "Offsides", foul: "Fouls", yellow: "Yellow Cards", red: "Red Cards" };
const adminStatNames = { total_shots: "Total Shots", shot_on: "(X) Shots on Target (X)", shot_off: "(O) Shots off Target (O)", shot_block: "(☐) Blocked Shots (☐)", shot_accuracy: "Shots Accuracy", pass_success: "(R1) Pass Completed (R1)", pass_failed: "(L1) Pass Failed (L1)", pass_accuracy: "Pass Accuracy", save: "(△) Keeper Saves (△)", clearance: "(L2) Clearances (L2)", interception: "(R2) Interceptions (R2)", corner: "(⇧) Corners (⇧)", offside: "(⇨) Offsides (⇨)", foul: "(⇦) Fouls (⇦)", yellow: "(⇩) Yellow Cards (⇩)", red: "Red Cards" };
let match = null, isLoading = false, isAdmin = false, savedMatchesCache = [], prevStatDisplay = { A: {}, B: {} };

// ELEMEN DOM UTAMA
const scoreA = document.getElementById("scoreA"), scoreB = document.getElementById("scoreB"), timer = document.getElementById("timer"), eventList = document.getElementById("eventList"), statusEl = document.getElementById("matchStatus");

// ==========================================
// HELPER: ANIMASI ANGKA, FORMAT WAKTU, BABAK, EVENT & KALKULASI
// ==========================================

function updateNumberWithAnim(el, newVal) {
    if (!el) return;
    const oldVal = el.textContent.trim();
    const nextVal = String(newVal);
    if (oldVal !== nextVal) {
        el.textContent = nextVal;
        el.classList.remove("number-bump");
        void el.offsetWidth;
        el.classList.add("number-bump");
    }
}

function formatTime(seconds) { const total = Math.floor(seconds || 0); return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`; }

function resolveHalfNumber(dataObj) { return !dataObj ? "1" : dataObj.current_half ? String(dataObj.current_half) : String(dataObj.saved_at || "").includes("Babak 2") ? "2" : "1"; }

function getTeamName(team) { return team === "A" ? match.team_names.A : match.team_names.B; }

function formatEventLabel(ev) {
    const baseLabel = ev.stat === "goal" ? "Goal" : ev.stat === "yellow" ? "Yellow Card" : ev.stat === "red" ? "Red Card" : ev.name;
    const detailText = ev.detail ? `${baseLabel} (${ev.detail})` : baseLabel;
    return ev.half ? `${detailText} [Babak ${ev.half}]` : detailText;
}

function computeDerivedStats(statsObj) {
    const sA = statsObj.A || {}, sB = statsObj.B || {};
    const totalShotsA = (sA.shot_on || 0) + (sA.shot_off || 0) + (sA.shot_block || 0), totalShotsB = (sB.shot_on || 0) + (sB.shot_off || 0) + (sB.shot_block || 0);
    const passTotA = (sA.pass_success || 0) + (sA.pass_failed || 0), passTotB = (sB.pass_success || 0) + (sB.pass_failed || 0), totalPassSuccess = (sA.pass_success || 0) + (sB.pass_success || 0);
    const possA = totalPassSuccess > 0 ? Math.round(((sA.pass_success || 0) / totalPassSuccess) * 100) : 50;
    return {
        possA, possB: 100 - possA,
        A: { ...sA, total_shots: totalShotsA, shot_accuracy: totalShotsA > 0 ? Math.round(((sA.shot_on || 0) / totalShotsA) * 100) : 0, pass_accuracy: passTotA > 0 ? Math.round(((sA.pass_success || 0) / passTotA) * 100) : 0 },
        B: { ...sB, total_shots: totalShotsB, shot_accuracy: totalShotsB > 0 ? Math.round(((sB.shot_on || 0) / totalShotsB) * 100) : 0, pass_accuracy: passTotB > 0 ? Math.round(((sB.pass_success || 0) / passTotB) * 100) : 0 }
    };
}

function showError(error) { alert(error.message || "Terjadi kesalahan."); }

// ==========================================
// PENGATURAN ROLE & SINKRONISASI DATA
// ==========================================

function updateRoleUI() {
    const adminControls = document.getElementById("adminControls"), savedSection = document.getElementById("savedMatchesSection"), authBtn = document.getElementById("authBtn"), roleBadge = document.getElementById("roleBadge");
    if (adminControls) adminControls.style.display = isAdmin ? "flex" : "none";
    if (savedSection) savedSection.style.display = isAdmin ? "block" : "none";
    if (authBtn) authBtn.textContent = isAdmin ? "🚪 LOGOUT" : "🔒 ADMIN LOGIN";
    if (roleBadge) roleBadge.textContent = isAdmin ? "ADMIN MODE" : "VIEWER MODE";
    if (match) renderStatsAndPossession();
}

async function loadState() {
    if (isLoading) return;
    isLoading = true;
    try {
        match = await getMatchState();
        if (isAdmin !== Boolean(match.is_admin)) { isAdmin = Boolean(match.is_admin); updateRoleUI(); if (isAdmin) loadSavedMatches(); }
        const inputTeamA = document.getElementById("teamAName"), inputTeamB = document.getElementById("teamBName");
        if (inputTeamA) inputTeamA.value = match.team_names.A;
        if (inputTeamB) inputTeamB.value = match.team_names.B;
        if (match.current_half) updateHalfIndicatorUI(match.current_half);
        render();
    } catch (error) { console.error("Failed to load match data:", error); } finally { isLoading = false; }
}

// ==========================================
// RENDER DASHBOARD
// ==========================================

function renderStatus() {
    if (!statusEl) return;
    const statusClass = match.status === "LIVE" ? "live" : match.status === "PAUSED" ? "paused" : "not-started";
    statusEl.className = `match-status ${statusClass}`;
    statusEl.innerHTML = `<span class="status-indicator"></span> ${match.status} • BABAK ${resolveHalfNumber(match)}`;
}

function renderStatsAndPossession() {
    const derived = computeDerivedStats(match.statistics);
    const elSuccA = document.getElementById("passSuccessA"), elSuccB = document.getElementById("passSuccessB"), elBarA = document.getElementById("passBarA"), elBarB = document.getElementById("passBarB");
    if (elSuccA) updateNumberWithAnim(elSuccA, `${derived.possA}%`);
    if (elSuccB) updateNumberWithAnim(elSuccB, `${derived.possB}%`);
    if (elBarA) elBarA.style.width = `${derived.possA}%`;
    if (elBarB) elBarB.style.width = `${derived.possB}%`;

    const container = document.getElementById("fotmobStats");
    if (!container) return;

    if (!container.dataset.initialized) {
        container.innerHTML = "";
        for (const stat in statNames) {const row = document.createElement("div");row.className = "fotmob-row";row.innerHTML = `<div class="fotmob-val-left"><span id="stat-val-A-${stat}" class="stat-pill">0</span></div><div id="stat-label-${stat}" class="fotmob-label">${statNames[stat]}</div><div class="fotmob-val-right"><span id="stat-val-B-${stat}" class="stat-pill">0</span></div>`;container.appendChild(row);}container.dataset.initialized = "true";}
        const activeLabels = isAdmin ? adminStatNames : statNames;

    for (const stat in statNames) {
        const labelEl = document.getElementById(`stat-label-${stat}`);
        if (labelEl && labelEl.textContent !== activeLabels[stat]) {labelEl.textContent = activeLabels[stat];}

        const valA = derived.A[stat] ?? 0, valB = derived.B[stat] ?? 0, isPercent = ["pass_accuracy", "shot_accuracy"].includes(stat);
        const displayA = String(isPercent ? `${valA}%` : valA), displayB = String(isPercent ? `${valB}%` : valB);
        const elA = document.getElementById(`stat-val-A-${stat}`), elB = document.getElementById(`stat-val-B-${stat}`);

        if (elA) {elA.classList.toggle("lead-a", valA > valB); updateNumberWithAnim(elA, displayA);}
        if (elB) {elB.classList.toggle("lead-b", valB > valA);updateNumberWithAnim(elB, displayB);}
    }
}

function renderEvents() {
    if (!eventList) return;
    const importantEvents = (match.events || []).filter(ev => ["goal", "yellow", "red"].includes(ev.stat));
    const eventCountEl = document.getElementById("eventCount");
    if (eventCountEl) updateNumberWithAnim(eventCountEl, importantEvents.length);
    if (importantEvents.length === 0) { eventList.innerHTML = `<tr><td colspan="3" class="empty">No match events yet</td></tr>`; return; }

    eventList.innerHTML = "";
    for (const event of [...importantEvents].reverse()) {
        const row = document.createElement("tr");
        row.innerHTML = `<td>${formatTime(event.time)}</td><td>${getTeamName(event.team)}</td><td>${formatEventLabel(event)}</td>`;
        eventList.appendChild(row);
    }
}

function render() {
    if (!match) return;
    if (scoreA) updateNumberWithAnim(scoreA, match.score.A);
    if (scoreB) updateNumberWithAnim(scoreB, match.score.B);
    if (timer) timer.textContent = formatTime(match.elapsed);
    renderStatus(); renderStatsAndPossession(); renderEvents();
}

// ==========================================
// AKSI ADMIN, UNDO & KONTROL PERTANDINGAN
// ==========================================

const lastStatSubmitMap = {};

async function handleAddStat(team, stat) {
    const key = `${team}_${stat}`;
    const now = Date.now();
    if (lastStatSubmitMap[key] && (now - lastStatSubmitMap[key] < 150)) return;
    lastStatSubmitMap[key] = now;
    try {
        let detail = "";
        if (["goal", "yellow", "red"].includes(stat)) {const label = stat === "goal" ? "GOAL" : stat === "yellow" ? "YELLOW CARD" : "RED CARD";const input = prompt(`No. Punggung / Nama Pemain untuk ${label} Tim ${getTeamName(team)} (kosongkan jika tidak perlu):`);
            if (input === null) return;detail = input.trim();
        }
        await addStat(team, stat, detail);
        await loadState();
    } catch (error) {
        showError(error);
    }
}

async function requestUndoApi(team, stat = null) {
    if (stat && typeof apiUndoSpecificStat === "function") return await apiUndoSpecificStat(team, stat);
    if (!stat && typeof undoMatchStat === "function") return await undoMatchStat(team);
    if (typeof undoStat === "function") return await undoStat(team, stat);

    const response = await fetch("/api/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(stat ? { team, stat } : { team }) });
    const data = await response.json();
    if (!response.ok || data.status === "error") throw new Error(data.message || "Gagal melakukan Undo.");
    return data;
}

async function undoTeam(team) {
    if (!match || match.status !== "LIVE") { alert("Undo hanya bisa dilakukan saat status pertandingan LIVE (berjalan)."); return; }
    try { await requestUndoApi(team, null); await loadState(); } catch (error) { showError(error); }
}

const undoBtn = document.getElementById("undoBtn");
if (undoBtn) {
    undoBtn.onclick = function () {
        if (!match || match.status !== "LIVE") { alert("Klik START terlebih dahulu. Undo hanya aktif saat status LIVE."); return; }
        const team = prompt("Undo tindakan terakhir untuk tim mana? Ketik A atau B:");
        if (team === null) return;
        const selectedTeam = team.trim().toUpperCase();
        if (selectedTeam === "A" || selectedTeam === "B") undoTeam(selectedTeam); else alert("Masukkan huruf A atau B.");
    };
}

const authBtn = document.getElementById("authBtn");
if (authBtn) {
    authBtn.onclick = async function () {
        if (isAdmin) {
            if (!confirm("Logout from Admin mode?")) return;
            try { await adminLogout(); isAdmin = false; updateRoleUI(); } catch (error) { showError(error); }
        } else {
            const password = prompt("Enter Admin Password:");
            if (password === null) return;
            try { const res = await adminLogin(password); alert(res.message); isAdmin = true; updateRoleUI(); await loadSavedMatches(); } catch (error) { showError(error); }
        }
    };
}

const startBtn = document.getElementById("startBtn");
if (startBtn) startBtn.onclick = async function () { try { await startMatch(); await loadState(); } catch (error) { showError(error); } };

const pauseBtn = document.getElementById("pauseBtn");
if (pauseBtn) {
    pauseBtn.onclick = async function () {
        if (!match || match.status !== "LIVE" || !confirm("Jeda pertandingan sekarang? Data saat ini akan otomatis tersimpan ke riwayat.")) return;
        try { const res = await pauseMatch(); if (res.history) { savedMatchesCache = res.history; renderSavedMatches(); } await loadState(); } catch (error) { showError(error); }
    };
}

const newBtn = document.getElementById("newBtn");
if (newBtn) {
    newBtn.onclick = async function () {
        if (!confirm("Start a new match? Current match will be reset.")) return;
        try { const res = await newMatch(); if (res.history) { savedMatchesCache = res.history; renderSavedMatches(); } prevStatDisplay = { A: {}, B: {} }; updateHalfIndicatorUI("1"); await loadState(); } catch (error) { showError(error); }
    };
}

const editTeamBtn = document.getElementById("editTeamBtn");
if (editTeamBtn) {
    editTeamBtn.onclick = async function () {
        const teamA = prompt("Enter Team A name:", match.team_names.A);
        if (teamA === null) return;
        const teamB = prompt("Enter Team B name:", match.team_names.B);
        if (teamB === null) return;
        if (!teamA.trim() || !teamB.trim()) { alert("Team names cannot be empty."); return; }
        try { await saveTeamNames(teamA.trim(), teamB.trim()); await loadState(); } catch (error) { showError(error); }
    };
}

// ==========================================
// KEYBOARD SHORTCUT & DOUBLE CLICK (ADMIN)
// ==========================================

const keyboardMap = {
    // TEAM A
    "1": ["A", "pass_success"], "2": ["A", "pass_failed"], "3": ["A", "shot_on"], "4": ["A", "shot_off"], "q": ["A", "save"], "w": ["A", "foul"], "f": ["A", "yellow"], "z": ["A", "red"], "x": ["A", "goal"], "s": ["A", "corner"], "r": ["A", "shot_block"], "e": ["A", "clearance"], "a": ["A", "interception"], "d": ["A", "offside"],
    // TEAM B
    "7": ["B", "pass_success"], "8": ["B", "pass_failed"], "9": ["B", "shot_on"], "0": ["B", "shot_off"], "u": ["B", "save"], "i": ["B", "foul"], "l": ["B", "yellow"], "b": ["B", "red"], "n": ["B", "goal"], "j": ["B", "corner"], "p": ["B", "shot_block"], "o": ["B", "clearance"], "h": ["B", "interception"], "k": ["B", "offside"]
};

document.addEventListener("keydown", function (event) {
    if (!isAdmin || event.repeat) return;
    const active = document.activeElement;
    if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) return;

    if (event.ctrlKey) {
        const ctrlKey = event.key.toLowerCase();
        if (ctrlKey === "z") { event.preventDefault(); undoTeam("A"); return; }
        if (ctrlKey === "m") { event.preventDefault(); undoTeam("B"); return; }
        if (ctrlKey === "n") { event.preventDefault(); if (newBtn) newBtn.click(); return; }
    }

    if (event.code === "Space") { event.preventDefault(); if (match && match.status === "LIVE") { if (pauseBtn) pauseBtn.click(); } else { if (startBtn) startBtn.click(); } return; }

    const action = keyboardMap[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (action) { event.preventDefault(); handleAddStat(action[0], action[1]); }
});

if (scoreA) scoreA.addEventListener("dblclick", () => isAdmin && handleAddStat("A", "goal"));
if (scoreB) scoreB.addEventListener("dblclick", () => isAdmin && handleAddStat("B", "goal"));

// ==========================================
// RIWAYAT PERTANDINGAN (SAVED MATCH) & EKSPOR PDF
// ==========================================

async function loadSavedMatches() {
    try { const res = await getMatchHistory(); savedMatchesCache = res.history || []; renderSavedMatches(); } catch (error) { console.error("Failed to load saved matches:", error); }
}

function renderSavedMatches() {
    const tbody = document.getElementById("savedMatchList");
    if (!tbody) return;
    if (savedMatchesCache.length === 0) { tbody.innerHTML = `<tr><td colspan="4" class="empty">No saved matches yet</td></tr>`; return; }

    tbody.innerHTML = "";
    savedMatchesCache.forEach((item, index) => {
        const halfNum = resolveHalfNumber(item), halfColor = halfNum === "2" ? "#ea580c" : "#16a34a", cleanDate = String(item.saved_at || "").replace(/\s*\(Babak\s*[12]\)/gi, "");
        const row = document.createElement("tr");
        row.innerHTML = `<td>${cleanDate}<span style="display:inline-block; background:${halfColor}; color:#fff; font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; margin-left:6px;">Babak ${halfNum}</span></td><td><strong>${item.team_names.A}</strong> ${item.score.A} - ${item.score.B} <strong>${item.team_names.B}</strong></td><td>${formatTime(item.elapsed)}</td><td><div class="saved-actions"><button class="btn" onclick="exportSavedMatchPDF(${index})">📄 PDF</button><button class="btn pause" onclick="handleLoadMatch(${item.id})">LOAD</button><button class="btn reset btn-delete-item" onclick="handleDeleteSavedMatch(${item.id})">🗑️</button></div></td>`;
        tbody.appendChild(row);
    });
}

const clearHistoryBtn = document.getElementById("clearHistoryBtn");
if (clearHistoryBtn) {
    clearHistoryBtn.onclick = async function () {
        if (!confirm("Delete all saved matches?")) return;
        try { await clearMatchHistory(); savedMatchesCache = []; renderSavedMatches(); } catch (error) { showError(error); }
    };
}

function generateMatchPDF(dataObj, reportDate = null) {
    if (!window.jspdf) { alert("Library jsPDF gagal dimuat. Pastikan file lokal jspdf.umd.min.js tersedia."); return; }
    const { jsPDF } = window.jspdf, doc = new jsPDF();
    const teamA = dataObj.team_names.A, teamB = dataObj.team_names.B, duration = formatTime(dataObj.elapsed), halfNum = resolveHalfNumber(dataObj);
    const cleanDate = (reportDate || new Date().toLocaleString("en-GB")).replace(/\s*\(Babak\s*[12]\)/gi, "");

    doc.setFontSize(18); doc.setFont("helvetica", "bold"); doc.text("FOOTBALL MATCH REPORT", 105, 18, { align: "center" });
    doc.setFontSize(10); doc.setFont("helvetica", "normal"); doc.setTextColor(100); doc.text(`Date: ${cleanDate}  |  Duration: ${duration}  |  Status: BABAK ${halfNum}`, 105, 25, { align: "center" });
    doc.setDrawColor(200); doc.setFillColor(245, 247, 250); doc.roundedRect(14, 30, 182, 22, 3, 3, "FD");
    doc.setTextColor(20); doc.setFontSize(14); doc.setFont("helvetica", "bold"); doc.text(teamA, 55, 43, { align: "center" });
    doc.setFontSize(18); doc.text(`${dataObj.score.A}  -  ${dataObj.score.B}`, 105, 44, { align: "center" });
    doc.setFontSize(14); doc.text(teamB, 155, 43, { align: "center" });

    const derived = computeDerivedStats(dataObj.statistics), statRows = [[`${derived.possA}%`, "Ball Possession (Pass Distribution)", `${derived.possB}%`]];
    for (const key in statNames) {
        const isPercent = ["pass_accuracy", "shot_accuracy"].includes(key);
        statRows.push([isPercent ? `${derived.A[key]}%` : (derived.A[key] ?? 0), statNames[key], isPercent ? `${derived.B[key]}%` : (derived.B[key] ?? 0)]);
    }

    doc.autoTable({ startY: 58, head: [[teamA, `MATCH STATISTICS (BABAK ${halfNum})`, teamB]], body: statRows, theme: "grid", headStyles: { fillColor: [30, 41, 59], halign: "center" }, columnStyles: { 0: { halign: "center", fontStyle: "bold", cellWidth: 50 }, 1: { halign: "center" }, 2: { halign: "center", fontStyle: "bold", cellWidth: 50 } }, styles: { fontSize: 9.5, cellPadding: 3 } });

    const finalY = doc.lastAutoTable.finalY + 10;
    doc.setFontSize(12); doc.setFont("helvetica", "bold"); doc.text("MATCH EVENTS TIMELINE", 14, finalY);

    const filteredEvents = (dataObj.events || []).filter(ev => ["goal", "yellow", "red"].includes(ev.stat));
    const eventRows = filteredEvents.length > 0 ? filteredEvents.map(ev => {
        const baseEvent = ev.stat === "goal" ? "Goal" : ev.stat === "yellow" ? "Yellow Card" : ev.stat === "red" ? "Red Card" : ev.name;
        return [formatTime(ev.time), ev.half ? `Babak ${ev.half}` : `Babak ${halfNum}`, ev.team === "A" ? teamA : teamB, ev.detail ? `${baseEvent} (${ev.detail})` : baseEvent];
    }) : [["-", "-", "-", "No goals or cards recorded"]];

    doc.autoTable({ startY: finalY + 4, head: [["TIME", "HALF", "TEAM", "EVENT"]], body: eventRows, theme: "striped", headStyles: { fillColor: [51, 65, 85] }, styles: { fontSize: 9, cellPadding: 2.5 } });
    doc.save(`${`Match_${teamA}_vs_${teamB}_Babak_${halfNum}`.replace(/\s+/g, "_")}.pdf`);
}

const exportPdfBtn = document.getElementById("exportPdfBtn");
if (exportPdfBtn) exportPdfBtn.onclick = () => match && generateMatchPDF(match);
window.exportSavedMatchPDF = function (index) { const item = savedMatchesCache[index]; if (item) generateMatchPDF(item, item.saved_at); };
window.handleLoadMatch = async function (id) { if (!confirm("Muat pertandingan ini ke layar utama? Data aktif saat ini akan diganti.")) return; try { await loadSavedMatchToDashboard(id); await loadState(); } catch (error) { showError(error); } };
window.handleDeleteSavedMatch = async function (id) { if (!confirm("Hapus riwayat pertandingan ini?")) return; try { const res = await deleteMatchHistoryItem(id); savedMatchesCache = res.history || []; renderSavedMatches(); } catch (error) { showError(error); } };

// ==========================================
// DUAL STIK PS M-TECH + MENU PILIH STIK
// ==========================================

const MTECH_SINGLE_BUTTON_MAP = {
    0: "save",         // Segitiga -> Keeper Saves
    1: "shot_off",     // Bulat    -> Off Target
    2: "shot_on",      // Silang   -> Shot on Target
    3: "shot_block",   // Kotak    -> Blocked Shot
    4: "pass_failed",  // L1       -> Pass Failed
    5: "pass_success", // R1       -> Pass Success
    6: "clearance",    // L2       -> Clearance
    7: "interception", // R2       -> Interception
    12: "corner",      // D-Pad Atas
    13: "yellow",      // D-Pad Bawah
    14: "foul",        // D-Pad Kiri
    15: "offside"      // D-Pad Kanan
};

let assignedGamepadIndex = { A: "0", B: "1" };

const gamepadStates = {
    0: { prevButtons: {}, prevDpad: { up: false, down: false, left: false, right: false }, comboCounters: { x: 0, tri: 0 }, lastComboTime: 0 },
    1: { prevButtons: {}, prevDpad: { up: false, down: false, left: false, right: false }, comboCounters: { x: 0, tri: 0 }, lastComboTime: 0 },
    2: { prevButtons: {}, prevDpad: { up: false, down: false, left: false, right: false }, comboCounters: { x: 0, tri: 0 }, lastComboTime: 0 },
    3: { prevButtons: {}, prevDpad: { up: false, down: false, left: false, right: false }, comboCounters: { x: 0, tri: 0 }, lastComboTime: 0 }
};

let isGamepadPanelMinimized = false;

function renderGamepadSelectorPanel() {
    let panel = document.getElementById("mtech-gamepad-panel");
    if (!panel) {
        panel = document.createElement("div"); panel.id = "mtech-gamepad-panel";
        panel.style.cssText = `position: fixed; bottom: 14px; right: 14px; background: #1e293b; color: #f8fafc; border: 1px solid #334155; border-radius: 10px; padding: 10px 14px; font-size: 13px; z-index: 9999; box-shadow: 0 6px 18px rgba(0,0,0,0.35); display: flex; flex-direction: column; gap: 8px;`;
        document.body.appendChild(panel);
    }

    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [], connectedList = [];
    for (let i = 0; i < gamepads.length; i++) if (gamepads[i]) connectedList.push({ index: String(i), label: `Stik ${i + 1} (${gamepads[i].id.slice(0, 15)}...)` });

    if (isGamepadPanelMinimized) {
        panel.style.padding = "6px 12px";
        panel.innerHTML = `<button id="btn-open-stik-panel" style="background:transparent; color:#38bdf8; border:none; cursor:pointer; font-weight:600; font-size:12px; display:flex; align-items:center; gap:6px; padding:0;">🎮 Stik (${connectedList.length}) ▲</button>`;
        document.getElementById("btn-open-stik-panel").onclick = () => { isGamepadPanelMinimized = false; renderGamepadSelectorPanel(); };
        return;
    }

    panel.style.padding = "10px 14px";
    if (connectedList.length === 0) {
        panel.innerHTML = `<div style="display:flex; align-items:center; justify-content:space-between; gap:10px; color:#94a3b8;"><span>🎮 Stik PS belum aktif (Colok & tekan tombol)</span><button id="btn-close-stik-panel" title="Tutup" style="background:#334155; color:#cbd5e1; border:none; border-radius:4px; padding:2px 7px; cursor:pointer; font-size:11px;">✕</button></div>`;
        document.getElementById("btn-close-stik-panel").onclick = () => { isGamepadPanelMinimized = true; renderGamepadSelectorPanel(); };
        return;
    }

    const buildOptions = (selectedVal) => `<option value="">-- Tidak Pakai Stik --</option>` + connectedList.map(gp => `<option value="${gp.index}" ${gp.index === selectedVal ? "selected" : ""}>${gp.label}</option>`).join("");
    const nameA = match?.team_names?.A || "Tim A (Home)", nameB = match?.team_names?.B || "Tim B (Away)";

    panel.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; border-bottom:1px solid #334155; padding-bottom:5px;"><strong style="color:#38bdf8;">🎮 Stik PS (${connectedList.length})</strong><div style="display:flex; align-items:center; gap:5px;"><button id="btn-swap-stik" style="background:#0284c7; color:#fff; border:none; border-radius:5px; padding:3px 8px; cursor:pointer; font-size:11px;">⇄ Tukar</button><button id="btn-close-stik-panel" title="Sembunyikan Jendela" style="background:#475569; color:#fff; border:none; border-radius:5px; padding:3px 7px; cursor:pointer; font-size:11px;">✕</button></div></div><div style="display:flex; align-items:center; justify-content:space-between; gap:10px;"><label for="select-stik-a" style="font-weight:600; color:#4ade80;">${nameA}:</label><select id="select-stik-a" style="background:#0f172a; color:#fff; border:1px solid #475569; border-radius:5px; padding:4px 6px;">${buildOptions(assignedGamepadIndex.A)}</select></div><div style="display:flex; align-items:center; justify-content:space-between; gap:10px;"><label for="select-stik-b" style="font-weight:600; color:#f87171;">${nameB}:</label><select id="select-stik-b" style="background:#0f172a; color:#fff; border:1px solid #475569; border-radius:5px; padding:4px 6px;">${buildOptions(assignedGamepadIndex.B)}</select></div>`;

    document.getElementById("btn-close-stik-panel").onclick = () => { isGamepadPanelMinimized = true; renderGamepadSelectorPanel(); };
    document.getElementById("select-stik-a").onchange = (e) => { assignedGamepadIndex.A = e.target.value; if (assignedGamepadIndex.A !== "" && assignedGamepadIndex.A === assignedGamepadIndex.B) { assignedGamepadIndex.B = ""; renderGamepadSelectorPanel(); } };
    document.getElementById("select-stik-b").onchange = (e) => { assignedGamepadIndex.B = e.target.value; if (assignedGamepadIndex.B !== "" && assignedGamepadIndex.B === assignedGamepadIndex.A) { assignedGamepadIndex.A = ""; renderGamepadSelectorPanel(); } };
    document.getElementById("btn-swap-stik").onclick = () => { const temp = assignedGamepadIndex.A; assignedGamepadIndex.A = assignedGamepadIndex.B; assignedGamepadIndex.B = temp; renderGamepadSelectorPanel(); };
}

let isSubmittingUndoSpecific = false;

async function handleUndoSpecific(team, stat) {
    if (isSubmittingUndoSpecific) return;
    if (!match || match.status !== "LIVE") { alert("Undo stik hanya bisa dilakukan saat pertandingan LIVE."); return; }
    isSubmittingUndoSpecific = true;
    try { await requestUndoApi(team, stat); await loadState(); } catch (err) { console.warn("Undo spesifik gagal:", err.message); showError(err); } finally { setTimeout(() => { isSubmittingUndoSpecific = false; }, 250); }
}

function executeGamepadAction(team, stat, isUndoMode) { if (isUndoMode) handleUndoSpecific(team, stat); else handleAddStat(team, stat); }

function getMtechDpadState(gp) {
    const pov = gp.axes[9], povActive = typeof pov === "number" && pov <= 1.05;
    return {
        up: (povActive && pov >= -1.05 && pov <= -0.75) || Boolean(gp.buttons[12]?.pressed),
        down: (povActive && pov >= -0.05 && pov <= 0.35) || Boolean(gp.buttons[13]?.pressed),
        left: (povActive && pov >= 0.50 && pov <= 0.85) || Boolean(gp.buttons[14]?.pressed),
        right: (povActive && pov >= -0.60 && pov <= -0.25) || Boolean(gp.buttons[15]?.pressed)
    };
}

function pollDualMtechGamepads() {
    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
    ["A", "B"].forEach((team) => {
        const idxStr = assignedGamepadIndex[team];
        if (idxStr === "" || idxStr === null || idxStr === undefined) return;
        const gpIndex = Number(idxStr), gp = gamepads[gpIndex];
        if (!gp) return;

        const state = gamepadStates[gpIndex], now = Date.now();
        const isLeftStickDown = (gp.axes[1] || 0) > 0.55;
        const isRightStickDown = (gp.axes[2] || 0) > 0.55 || (gp.axes[3] || 0) > 0.55 || (gp.axes[5] || 0) > 0.55;

        if (!isRightStickDown || (now - state.lastComboTime > 3000)) { state.comboCounters.x = 0; state.comboCounters.tri = 0; }

        gp.buttons.forEach((btn, idx) => {
            if (idx >= 12 && idx <= 15) return;
            const isPressed = btn.pressed || btn.value > 0.5, wasPressed = state.prevButtons[idx] || false;
            if (isPressed && !wasPressed) {
                if (isRightStickDown) {
                    if (idx === 2) { state.comboCounters.x += 1; state.lastComboTime = now; if (state.comboCounters.x >= 3) { state.comboCounters.x = 0; executeGamepadAction(team, "goal", isLeftStickDown); } }
                    else if (idx === 0) { state.comboCounters.tri += 1; state.lastComboTime = now; if (state.comboCounters.tri >= 3) { state.comboCounters.tri = 0; executeGamepadAction(team, "red", isLeftStickDown); } }
                } else {
                    const stat = MTECH_SINGLE_BUTTON_MAP[idx];
                    if (stat) executeGamepadAction(team, stat, isLeftStickDown);
                }
            }
            state.prevButtons[idx] = isPressed;
        });

        const dpad = getMtechDpadState(gp);
        if (dpad.up && !state.prevDpad.up) executeGamepadAction(team, "corner", isLeftStickDown);
        if (dpad.down && !state.prevDpad.down) executeGamepadAction(team, "yellow", isLeftStickDown);
        if (dpad.left && !state.prevDpad.left) executeGamepadAction(team, "foul", isLeftStickDown);
        if (dpad.right && !state.prevDpad.right) executeGamepadAction(team, "offside", isLeftStickDown);
        state.prevDpad = dpad;
    });
    requestAnimationFrame(pollDualMtechGamepads);
}

window.addEventListener("gamepadconnected", renderGamepadSelectorPanel);
window.addEventListener("gamepaddisconnected", renderGamepadSelectorPanel);

// =========================================================================
// MENU SETUP PERTANDINGAN (Server) & INDIKATOR BABAK 1 / BABAK 2
// =========================================================================

function updateHalfIndicatorUI(halfValue) {
    const half = String(halfValue || "1");
    let badge = document.getElementById("activeHalfBadge");
    if (!badge) {
        badge = document.createElement("button"); badge.id = "activeHalfBadge"; badge.type = "button"; badge.title = "Klik untuk pindah Babak 1 / Babak 2";
        const targetContainer = document.getElementById("adminControls") || document.querySelector(".admin-controls") || document.querySelector("header");
        if (targetContainer) { badge.style.cssText = "border:none; border-radius:6px; padding:6px 12px; font-weight:800; cursor:pointer; margin-left:6px; font-size:13px;"; targetContainer.appendChild(badge); }
        else { badge.style.cssText = "position:fixed; top:12px; left:12px; z-index:9999; border:none; border-radius:8px; padding:8px 14px; font-weight:800; cursor:pointer; box-shadow:0 4px 12px rgba(0,0,0,0.4);"; document.body.appendChild(badge); }
    }

    badge.onclick = async () => {
        const nextHalf = badge.dataset.half === "1" ? "2" : "1";
        if (!confirm(`Pindahkan pertandingan ke BABAK ${nextHalf}?`)) return;
        try {
            const res = await updateAksimayaHalf(nextHalf);
            const selectEl = document.getElementById("setupHalf");
            if (selectEl) selectEl.value = nextHalf;
            updateHalfIndicatorUI(nextHalf); showHalfToast(`Pertandingan sekarang memasuki BABAK ${nextHalf}`);
            if (res && res.history) { savedMatchesCache = res.history; renderSavedMatches(); }
            await loadState();
        } catch (err) { alert("Gagal mengganti babak: " + err.message); }
    };

    badge.dataset.half = half;
    if (half === "2") { badge.textContent = "⏱️ BABAK 2"; badge.style.background = "#ea580c"; badge.style.color = "#ffffff"; }
    else { badge.textContent = "⏱️ BABAK 1"; badge.style.background = "#16a34a"; badge.style.color = "#ffffff"; }
}

function showHalfToast(message) {
    let toast = document.getElementById("halfSwitchToast");
    if (!toast) {
        toast = document.createElement("div"); toast.id = "halfSwitchToast";
        toast.style.cssText = `position: fixed; top: 64px; left: 50%; transform: translateX(-50%); background: #0f172a; color: #38bdf8; border: 2px solid #38bdf8; padding: 12px 22px; border-radius: 10px; font-weight: 800; font-size: 15px; z-index: 10001; box-shadow: 0 10px 25px rgba(0,0,0,0.5); transition: opacity 0.3s;`;
        document.body.appendChild(toast);
    }
    toast.textContent = `📢 ${message}`; toast.style.opacity = "1";
    clearTimeout(toast._timer); toast._timer = setTimeout(() => { toast.style.opacity = "0"; }, 3500);
}

function initAksimayaSetupUI() {
    const targetContainer = document.getElementById("adminControls") || document.querySelector(".admin-controls") || document.querySelector(".header-actions") || document.querySelector("header");
    let setupBtn = document.getElementById("openSetupModalBtn");
    if (!setupBtn) {
        setupBtn = document.createElement("button"); setupBtn.id = "openSetupModalBtn"; setupBtn.type = "button"; setupBtn.className = "btn"; setupBtn.textContent = "⚙️ SETUP API";
        if (targetContainer) { setupBtn.style.cssText = "background:#0284c7; color:#fff; border:none; border-radius:6px; padding:6px 12px; font-weight:700; cursor:pointer; margin-left:6px;"; targetContainer.appendChild(setupBtn); }
        else { setupBtn.style.cssText = "position:fixed; top:12px; right:12px; z-index:9999; background:#0284c7; color:#fff; border:1px solid #38bdf8; border-radius:8px; padding:8px 14px; font-weight:700; cursor:pointer; box-shadow:0 4px 12px rgba(0,0,0,0.4);"; document.body.appendChild(setupBtn); }
    }
    setupBtn.onclick = openAksimayaSetupModal;
    updateHalfIndicatorUI(match?.current_half || "1");

    if (!document.getElementById("aksimayaSetupModal")) {
        const modal = document.createElement("div"); modal.id = "aksimayaSetupModal";
        modal.style.cssText = `display: none; position: fixed; inset: 0; background: rgba(15, 23, 42, 0.75); z-index: 10000; align-items: center; justify-content: center; padding: 16px;`;
        modal.innerHTML = `<div style="background:#1e293b; color:#f8fafc; border:1px solid #334155; border-radius:12px; width:100%; max-width:460px; padding:20px; box-shadow:0 15px 35px rgba(0,0,0,0.5);"><div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #334155; padding-bottom:10px; margin-bottom:14px;"><h3 style="margin:0; font-size:16px; color:#38bdf8;">⚙️ Setup Pertandingan (Server Panitia)</h3><button id="closeSetupModalBtn" type="button" style="background:#475569; color:#fff; border:none; border-radius:6px; padding:4px 9px; cursor:pointer;">✕</button></div><div style="display:flex; flex-direction:column; gap:10px; font-size:13px;"><div><label style="display:block; margin-bottom:4px; color:#cbd5e1;">URL Server API (localApi):</label><input id="setupBaseUrl" type="text" value="http://127.0.0.1:8000" style="width:100%; box-sizing:border-box; padding:8px; border-radius:6px; border:1px solid #475569; background:#0f172a; color:#fff;"></div><div><label style="display:block; margin-bottom:4px; color:#cbd5e1;">Slug Event / Turnamen:</label><input id="setupEventSlug" type="text" value="srikandi-merdeka-cup-2026" style="width:100%; box-sizing:border-box; padding:8px; border-radius:6px; border:1px solid #475569; background:#0f172a; color:#fff;"></div><div style="display:flex; gap:10px;"><div style="flex:1;"><label style="display:block; margin-bottom:4px; color:#cbd5e1;">Lapangan (lap):</label><input id="setupLap" type="text" value="1" style="width:100%; box-sizing:border-box; padding:8px; border-radius:6px; border:1px solid #475569; background:#0f172a; color:#fff;"></div><div style="flex:1;"><label style="display:block; margin-bottom:4px; color:#cbd5e1;">Babak (Half):</label><select id="setupHalf" style="width:100%; box-sizing:border-box; padding:8px; border-radius:6px; border:1px solid #475569; background:#0f172a; color:#fff;"><option value="1">Babak 1 (Half 1)</option><option value="2">Babak 2 (Half 2)</option></select></div></div><button id="btnPullMatchData" type="button" style="margin-top:6px; background:#16a34a; color:#fff; border:none; border-radius:8px; padding:10px; font-weight:700; cursor:pointer;">🔄 Tarik Data Pertandingan dari Server</button><div id="setupResultBox" style="margin-top:6px; background:#0f172a; border:1px solid #334155; border-radius:8px; padding:10px; font-size:12px; line-height:1.6; color:#94a3b8;">Status: Belum ditarik dari server.</div></div></div>`;
        document.body.appendChild(modal);

        document.getElementById("closeSetupModalBtn").onclick = () => { modal.style.display = "none"; };
        document.getElementById("setupHalf").onchange = async (e) => {
            const selectedHalf = e.target.value;
            try { const res = await updateAksimayaHalf(selectedHalf); updateHalfIndicatorUI(selectedHalf); showHalfToast(`Pertandingan sekarang memasuki BABAK ${selectedHalf}`); if (res && res.history) { savedMatchesCache = res.history; renderSavedMatches(); } await loadState(); } catch (err) { console.warn(err); }
        };

        document.getElementById("btnPullMatchData").onclick = async () => {
            const btn = document.getElementById("btnPullMatchData"), resultBox = document.getElementById("setupResultBox");
            const base_url = document.getElementById("setupBaseUrl").value.trim(), event_slug = document.getElementById("setupEventSlug").value.trim(), lap = document.getElementById("setupLap").value.trim(), current_half = document.getElementById("setupHalf").value;
            btn.disabled = true; btn.textContent = "⏳ Menarik data...";
            try {
                const res = await syncAksimayaSetup({ base_url, event_slug, lap, current_half }), cfg = res.config;
                resultBox.innerHTML = `<div style="color:#4ade80; font-weight:700;">✅ ${res.message}</div><div><strong>Match ID:</strong> ${cfg.match_id || "-"}</div><div><strong>Home (1):</strong> ${res.team_names.A} <span style="color:#64748b;">(${cfg.team_id_A || "no-id"})</span></div><div><strong>Away (0):</strong> ${res.team_names.B} <span style="color:#64748b;">(${cfg.team_id_B || "no-id"})</span></div><div><strong>Event UID:</strong> ${cfg.event_uid} | <strong>Rally:</strong> ${cfg.rally_no} | <strong>Babak:</strong> ${cfg.current_half}</div>`;
                updateHalfIndicatorUI(cfg.current_half); await loadState(); renderGamepadSelectorPanel();
            } catch (err) { resultBox.innerHTML = `<div style="color:#f87171; font-weight:700;">❌ ${err.message}</div>`; } finally { btn.disabled = false; btn.textContent = "🔄 Tarik Data Pertandingan dari Server"; }
        };
    }
}

async function openAksimayaSetupModal() {
    initAksimayaSetupUI();
    const modal = document.getElementById("aksimayaSetupModal");
    modal.style.display = "flex";
    try {
        const res = await getAksimayaSetup(), cfg = res.config;
        document.getElementById("setupBaseUrl").value = cfg.base_url || "http://127.0.0.1:8000";
        document.getElementById("setupEventSlug").value = cfg.event_slug || "srikandi-merdeka-cup-2026";
        document.getElementById("setupLap").value = cfg.lap || "1";
        document.getElementById("setupHalf").value = cfg.current_half || "1";
        if (cfg.enabled && cfg.match_id) document.getElementById("setupResultBox").innerHTML = `<div style="color:#38bdf8; font-weight:700;">🔗 Terhubung: ${res.team_names.A} vs ${res.team_names.B}</div><div><strong>Match ID:</strong> ${cfg.match_id} | <strong>Babak:</strong> ${cfg.current_half}</div><div><strong>Sync Terakhir:</strong> ${cfg.last_sync_status}</div>`;
    } catch (err) { console.warn("Gagal memuat konfigurasi setup:", err); }
}

// ==========================================
// INISIALISASI APLIKASI
// ==========================================

function bootstrapApp() {
    updateRoleUI(); initAksimayaSetupUI(); renderGamepadSelectorPanel(); loadState();
    setInterval(loadState, 500); requestAnimationFrame(pollDualMtechGamepads);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootstrapApp); else bootstrapApp();