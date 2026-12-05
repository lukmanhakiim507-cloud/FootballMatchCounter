import json, sqlite3, threading, time
from datetime import datetime
from functools import wraps
from pathlib import Path
import requests
from flask import Flask, jsonify, request, send_from_directory, session

# KONFIGURASI APLIKASI 

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
DB_FILE = BASE_DIR / "football_match.db"

app = Flask(__name__, static_folder=str(FRONTEND_DIR), static_url_path="")
app.secret_key = "FootballMatch"
ADMIN_PASSWORD = "0p9o8i7u6y"

STAT_NAMES = {"goal": "Goal", "corner": "Corner", "pass_success": "Pass Completed", "pass_failed": "Pass Failed", "shot_on": "Shots on Target", "shot_off": "Shots off Target", "shot_block": "Blocked Shots", "shot_accuracy": "Shots Accuracy", "save": "Keeper Saves", "clearance": "Clearances", "interception": "Interceptions", "offside": "Offsides", "foul": "Fouls", "yellow": "Yellow Cards", "red": "Red Cards"}
DEFAULT_TEAM_NAMES = {"A": "Tim A", "B": "Tim B"}
DEFAULT_AKSIMAYA_MAP = {"shot_on": {"name": "shots_on_target", "type": "attack"}, "shot_off": {"name": "shots_off_target", "type": "attack"}, "shot_block": {"name": "blocked_shots", "type": "attack"}, "pass_success": {"name": "pass_completed", "type": "attack"}, "pass_failed": {"name": "pass_failed", "type": "attack"}, "save": {"name": "keeper_saves", "type": "defense"}, "clearance": {"name": "clearances", "type": "defense"}, "interception": {"name": "interceptions", "type": "defense"}, "corner": {"name": "corners", "type": "attack"}, "offside": {"name": "offsides", "type": "attack"}, "foul": {"name": "fouls", "type": "defense"}, "yellow": {"name": "yellow_cards", "type": "defense"}, "red": {"name": "red_cards", "type": "defense"}, "goal": {"name": "goals", "type": "attack"}}

# DATABASE LOKAL (SQLITE + ANTI LOCK)

def get_db():
    conn = sqlite3.connect(DB_FILE, timeout=30)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    with get_db() as conn:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), team_a TEXT NOT NULL, team_b TEXT NOT NULL)")
        conn.execute("INSERT OR IGNORE INTO settings (id, team_a, team_b) VALUES (1, 'Tim A', 'Tim B')")
        conn.execute("CREATE TABLE IF NOT EXISTS matches (id INTEGER PRIMARY KEY, saved_at TEXT NOT NULL, team_a TEXT NOT NULL, team_b TEXT NOT NULL, score_a INTEGER NOT NULL, score_b INTEGER NOT NULL, elapsed INTEGER NOT NULL, current_half TEXT DEFAULT '1', statistics TEXT NOT NULL, events TEXT NOT NULL)")
        # Tambahkan kolom current_half jika database lama belum memilikinya
        columns = [row["name"] for row in conn.execute("PRAGMA table_info(matches)").fetchall()]
        if "current_half" not in columns: conn.execute("ALTER TABLE matches ADD COLUMN current_half TEXT DEFAULT '1'")
        conn.commit()

init_db()
print("DATABASE SQLITE AKTIF DI:", DB_FILE)

def load_team_names():
    with get_db() as conn:
        row = conn.execute("SELECT team_a, team_b FROM settings WHERE id = 1").fetchone()
        if row: return {"A": row["team_a"], "B": row["team_b"]}
    return DEFAULT_TEAM_NAMES.copy()

def save_team_names_db(team_a, team_b):
    with get_db() as conn:
        conn.execute("UPDATE settings SET team_a = ?, team_b = ? WHERE id = 1", (team_a, team_b))
        conn.commit()

def load_match_history():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM matches ORDER BY id DESC LIMIT 20").fetchall()
        return [{"id": r["id"], "saved_at": r["saved_at"], "team_names": {"A": r["team_a"], "B": r["team_b"]}, "score": {"A": r["score_a"], "B": r["score_b"]}, "elapsed": r["elapsed"], "current_half": r["current_half"] or "1", "statistics": json.loads(r["statistics"]), "events": json.loads(r["events"])} for r in rows]

# STATE PERTANDINGAN DAN AUTO-SAVE 1 MENIT

state_lock = threading.Lock()
team_names = load_team_names()
action_history, elapsed_time, start_time, active_match_id = [], 0, None, None

aksimaya_config = {"enabled": False, "base_url": "http://127.0.0.1:8000", "event_slug": "srikandi-merdeka-cup-2026", "lap": "1", "match_id": "", "event_uid": "", "rally_no": 1, "current_half": "1", "team_id_A": "", "team_id_B": "", "stat_catalog": {}, "last_sync_status": "Belum terhubung ke server panitia"}
match_data = {"current_half": "1", "status": "NOT STARTED", "score": {"A": 0, "B": 0}, "statistics": {"A": {stat: 0 for stat in STAT_NAMES}, "B": {stat: 0 for stat in STAT_NAMES}}, "elapsed": 0, "events": []}

def get_elapsed_time():
    return int(elapsed_time + (time.monotonic() - start_time)) if (match_data["status"] == "LIVE" and start_time is not None) else int(elapsed_time)

def upsert_match_snapshot(is_auto=False, force_save=False):
    """Menyimpan atau memperbarui snapshot pertandingan ke database SQLite."""
    global active_match_id
    current_elapsed = get_elapsed_time()
    has_stats = any(val > 0 for team in ["A", "B"] for val in match_data["statistics"][team].values())
    if not force_save and current_elapsed == 0 and not has_stats: return load_match_history()
    if active_match_id is None: active_match_id = int(time.time() * 1000)

    half_now = str(match_data.get("current_half", "1"))
    timestamp_label = f"{datetime.now().strftime('%d/%m/%Y %H:%M:%S')} (Babak {half_now})" + (" [Auto]" if is_auto else "")

    with get_db() as conn:
        conn.execute("INSERT INTO matches (id, saved_at, team_a, team_b, score_a, score_b, elapsed, current_half, statistics, events) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET saved_at = excluded.saved_at, team_a = excluded.team_a, team_b = excluded.team_b, score_a = excluded.score_a, score_b = excluded.score_b, elapsed = excluded.elapsed, current_half = excluded.current_half, statistics = excluded.statistics, events = excluded.events", (active_match_id, timestamp_label, team_names["A"], team_names["B"], match_data["score"]["A"], match_data["score"]["B"], current_elapsed, half_now, json.dumps(match_data["statistics"], ensure_ascii=False), json.dumps(match_data["events"], ensure_ascii=False)))
        conn.commit()
    return load_match_history()

def auto_save_worker():
    """Thread latar belakang yang menyimpan data otomatis setiap 60 detik saat LIVE."""
    while True:
        time.sleep(60)
        with state_lock:
            if match_data["status"] == "LIVE":
                try:
                    upsert_match_snapshot(is_auto=True)
                    print(f"[AUTO-SAVE] Data tersimpan pada {datetime.now().strftime('%H:%M:%S')}")
                except Exception as err: print(f"[AUTO-SAVE ERROR] {err}")

threading.Thread(target=auto_save_worker, daemon=True).start()

# LOGIN ADMIN

def admin_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if not session.get("is_admin"): return jsonify({"status": "error", "message": "Akses ditolak. Silakan login sebagai Admin terlebih dahulu."}), 403
        return f(*args, **kwargs)
    return decorated_function

@app.route("/api/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}
    if data.get("password", "") == ADMIN_PASSWORD:
        session["is_admin"] = True
        return jsonify({"status": "success", "message": "Login Admin berhasil!"})
    return jsonify({"status": "error", "message": "Password salah!"}), 401

@app.route("/api/logout", methods=["POST"])
def logout():
    session.pop("is_admin", None)
    return jsonify({"status": "success", "message": "Logout berhasil."})

# ENDPOINT HALAMAN & DATA PERTANDINGAN

@app.route("/")
def home(): return send_from_directory(FRONTEND_DIR, "index.html")

@app.route("/api/state")
def get_state():
    with state_lock:
        match_data["elapsed"] = get_elapsed_time()
        return jsonify({**match_data, "team_names": team_names, "is_admin": bool(session.get("is_admin", False))})

@app.route("/api/teams", methods=["POST"])
@admin_required
def save_teams():
    global team_names
    data = request.get_json(silent=True)
    if not isinstance(data, dict): return jsonify({"status": "error", "message": "Data JSON tidak valid."}), 400
    team_a, team_b = data.get("teamA"), data.get("teamB")
    if not isinstance(team_a, str) or not isinstance(team_b, str): return jsonify({"status": "error", "message": "Nama tim harus berupa teks."}), 400
    team_a, team_b = team_a.strip(), team_b.strip()
    if not team_a or not team_b: return jsonify({"status": "error", "message": "Nama tim tidak boleh kosong."}), 400
    if len(team_a) > 30 or len(team_b) > 30: return jsonify({"status": "error", "message": "Nama tim maksimal 30 karakter."}), 400

    with state_lock:
        team_names = {"A": team_a, "B": team_b}
        save_team_names_db(team_a, team_b)
    return jsonify({"status": "success", "message": "Nama tim berhasil disimpan.", "teams": team_names})

# KOTROL PERTANDINGAN START PAUSE MATCH

@app.route("/api/match/start", methods=["POST"])
@admin_required
def start_match():
    global start_time
    with state_lock:
        if match_data["status"] == "LIVE": return jsonify({"status": "error", "message": "Pertandingan sudah berjalan."}), 400
        start_time = time.monotonic()
        match_data["status"] = "LIVE"
    return jsonify({"status": "success", "message": "Pertandingan dimulai atau dilanjutkan!", "match": match_data})

@app.route("/api/match/pause", methods=["POST"])
@admin_required
def pause_match():
    global elapsed_time, start_time
    with state_lock:
        if match_data["status"] != "LIVE": return jsonify({"status": "error", "message": "Pertandingan tidak sedang berjalan."}), 400
        if start_time is not None: elapsed_time += time.monotonic() - start_time
        start_time = None
        match_data["elapsed"] = int(elapsed_time)
        match_data["status"] = "PAUSED"
        updated_history = upsert_match_snapshot(is_auto=False)
    return jsonify({"status": "success", "message": "Pertandingan dijeda & otomatis tersimpan.", "match": match_data, "history": updated_history})

@app.route("/api/match/new", methods=["POST"])
@admin_required
def new_match():
    global action_history, elapsed_time, start_time, active_match_id
    with state_lock:
        match_data.update({"current_half": "1", "status": "NOT STARTED", "score": {"A": 0, "B": 0}, "statistics": {"A": {s: 0 for s in STAT_NAMES}, "B": {s: 0 for s in STAT_NAMES}}, "elapsed": 0, "events": []})
        aksimaya_config["current_half"] = "1"
        action_history, elapsed_time, start_time, active_match_id = [], 0, None, None
    return jsonify({"status": "success", "message": "Pertandingan baru berhasil dibuat!", "match": match_data, "history": load_match_history()})

# PENCATATAN DAN UNDO

@app.route("/api/stat", methods=["POST"])
@admin_required
def add_stat():
    global action_history
    data = request.get_json(silent=True)
    if not isinstance(data, dict): return jsonify({"status": "error", "message": "Data JSON tidak valid."}), 400
    team, stat = data.get("team"), data.get("stat")
    if team not in ["A", "B"]: return jsonify({"status": "error", "message": "Tim harus A atau B."}), 400
    if not isinstance(stat, str) or stat not in STAT_NAMES: return jsonify({"status": "error", "message": "Jenis statistik tidak dikenal."}), 400

    with state_lock:
        if match_data["status"] != "LIVE": return jsonify({"status": "error", "message": "Pertandingan belum dimulai atau sedang dijeda."}), 400
        match_data["statistics"][team][stat] += 1
        if stat == "goal": match_data["score"][team] += 1
        raw_detail = data.get("detail", "")
        detail = raw_detail.strip()[:30] if isinstance(raw_detail, str) else ""
        event = None
        if stat in ["goal", "yellow", "red"]:
            event = {"team": team, "stat": stat, "name": f"{STAT_NAMES[stat]} ({detail})" if detail else STAT_NAMES[stat], "detail": detail, "half": match_data["current_half"], "time": get_elapsed_time()}
            match_data["events"].append(event)
        action_history.append({"team": team, "stat": stat, "event": event})

    threading.Thread(target=push_stats_to_aksimaya, daemon=True).start()
    return jsonify({"status": "success", "message": f"{STAT_NAMES[stat]} Tim {team} berhasil ditambahkan.", "match": match_data})

@app.route("/api/undo", methods=["POST"])
@admin_required
def undo_stat():
    global action_history
    data = request.get_json(silent=True)
    if not isinstance(data, dict): return jsonify({"status": "error", "message": "Data JSON tidak valid."}), 400
    team, stat = data.get("team"), data.get("stat")
    if team not in ["A", "B"]: return jsonify({"status": "error", "message": "Tim harus A atau B."}), 400
    if stat is not None and (not isinstance(stat, str) or stat not in STAT_NAMES): return jsonify({"status": "error", "message": "Jenis statistik tidak dikenal."}), 400

    with state_lock:
        if match_data["status"] != "LIVE": return jsonify({"status": "error", "message": "Undo hanya bisa dilakukan saat pertandingan berjalan."}), 400
        action_index = next((i for i in range(len(action_history) - 1, -1, -1) if action_history[i]["team"] == team and (stat is None or action_history[i]["stat"] == stat)), None)
        if action_index is None: return jsonify({"status": "error", "message": "Tidak ada tindakan yang bisa dibatalkan."}), 400
        last_action = action_history.pop(action_index)
        undo_stat_name = last_action["stat"]
        match_data["statistics"][team][undo_stat_name] -= 1
        if undo_stat_name == "goal": match_data["score"][team] -= 1
        event = last_action["event"]
        if event is not None:
            for i in range(len(match_data["events"]) - 1, -1, -1):
                if match_data["events"][i] is event:
                    del match_data["events"][i]
                    break

    threading.Thread(target=push_stats_to_aksimaya, daemon=True).start()
    return jsonify({"status": "success", "message": f"{STAT_NAMES[undo_stat_name]} Tim {team} berhasil dibatalkan.", "match": match_data})

# riwayat pertandingan

@app.route("/api/history", methods=["GET"])
@admin_required
def get_history(): return jsonify({"status": "success", "history": load_match_history()})

@app.route("/api/history/<int:match_id>", methods=["DELETE"])
@admin_required
def delete_history_item(match_id):
    global active_match_id
    with get_db() as conn:
        cursor = conn.execute("DELETE FROM matches WHERE id = ?", (match_id,))
        conn.commit()
        if cursor.rowcount == 0: return jsonify({"status": "error", "message": "Riwayat pertandingan tidak ditemukan."}), 404
    if active_match_id == match_id: active_match_id = None
    return jsonify({"status": "success", "message": "Riwayat pertandingan berhasil dihapus.", "history": load_match_history()})

@app.route("/api/history/load", methods=["POST"])
@admin_required
def load_history_match():
    global team_names, elapsed_time, start_time, action_history, active_match_id
    match_id = (request.get_json(silent=True) or {}).get("id")
    with get_db() as conn:
        row = conn.execute("SELECT * FROM matches WHERE id = ?", (match_id,)).fetchone()
    if not row: return jsonify({"status": "error", "message": "Data riwayat pertandingan tidak ditemukan."}), 404

    with state_lock:
        active_match_id = row["id"]
        team_names = {"A": row["team_a"], "B": row["team_b"]}
        save_team_names_db(team_names["A"], team_names["B"])
        loaded_half = str(row["current_half"] or "1")
        match_data.update({"current_half": loaded_half, "status": "PAUSED", "score": {"A": row["score_a"], "B": row["score_b"]}, "elapsed": int(row["elapsed"]), "events": json.loads(row["events"])})
        aksimaya_config["current_half"] = loaded_half
        saved_stats = json.loads(row["statistics"])
        for team in ["A", "B"]:
            for stat in STAT_NAMES: match_data["statistics"][team][stat] = saved_stats.get(team, {}).get(stat, 0)
        elapsed_time, start_time, action_history = int(row["elapsed"]), None, []

    return jsonify({"status": "success", "message": f"Pertandingan (Babak {loaded_half}) berhasil dimuat ke dashboard!", "match": match_data})

@app.route("/api/history/clear", methods=["DELETE"])
@admin_required
def clear_history():
    global active_match_id
    with get_db() as conn:
        conn.execute("DELETE FROM matches")
        conn.commit()
    active_match_id = None
    return jsonify({"status": "success", "message": "Semua riwayat pertandingan berhasil dihapus."})

# setup api

def push_stats_to_aksimaya():
    with state_lock:
        if not aksimaya_config["enabled"] or not aksimaya_config["match_id"]: return
        url = f"{aksimaya_config['base_url'].rstrip('/')}/public/save-statistik/{aksimaya_config['match_id']}"
        payload_items = []
        for team_key, code in [("A", "1"), ("B", "0")]:
            team_id = aksimaya_config[f"team_id_{team_key}"]
            if not team_id: continue
            for local_stat, meta in DEFAULT_AKSIMAYA_MAP.items():
                payload_items.append({"name": meta["name"], "type": aksimaya_config["stat_catalog"].get(meta["name"], meta["type"]), "team": code, "team_id": team_id, "total": match_data["statistics"][team_key].get(local_stat, 0), "rally_no": aksimaya_config["rally_no"], "current_half": str(aksimaya_config["current_half"]), "event_uid": aksimaya_config["event_uid"]})

    try:
        res = requests.put(url, json={"data": payload_items}, timeout=5)
        with state_lock: aksimaya_config["last_sync_status"] = f"Terkirim ({datetime.now().strftime('%H:%M:%S')})" if res.ok else f"Gagal kirim (HTTP {res.status_code})"
    except Exception as err:
        with state_lock: aksimaya_config["last_sync_status"] = f"Error koneksi: {str(err)[:40]}"

@app.route("/api/setup/config", methods=["GET"])
@admin_required
def get_setup_config():
    with state_lock: return jsonify({"status": "success", "config": aksimaya_config.copy(), "team_names": team_names.copy()})

@app.route("/api/setup/sync", methods=["POST"])
@admin_required
def sync_setup_from_aksimaya():
    global team_names
    data = request.get_json(silent=True) or {}
    base_url, event_slug, lap, current_half = (data.get("base_url") or "").strip().rstrip("/"), (data.get("event_slug") or "").strip(), str(data.get("lap") or "1").strip(), str(data.get("current_half") or "1").strip()
    if not base_url or not event_slug: return jsonify({"status": "error", "message": "URL Server API dan Nama Event wajib diisi."}), 400

    try:
        catalog = {}
        try:
            res_list = requests.get(f"{base_url}/public/list-statistik", timeout=8)
            if res_list.ok:
                list_json = res_list.json()
                items = list_json.get("data", list_json) if isinstance(list_json, dict) else list_json
                if isinstance(items, list):
                    for item in items:
                        if isinstance(item, dict) and "name" in item: catalog[item["name"]] = item.get("type", "attack")
        except Exception: pass

        res_match = requests.get(f"{base_url}/public/match-play", params={"lap": lap, "event": event_slug}, timeout=8)
        if not res_match.ok: return jsonify({"status": "error", "message": f"Server menolak permintaan (HTTP {res_match.status_code})."}), 400

        raw_json = res_match.json()
        match_info = raw_json.get("data", raw_json) if isinstance(raw_json, dict) else raw_json
        if isinstance(match_info, list): match_info = match_info[0] if len(match_info) > 0 else {}
        if not isinstance(match_info, dict) or not match_info: return jsonify({"status": "error", "message": "Tidak ada jadwal pertandingan aktif untuk event & lapangan tersebut."}), 404

        match_id = str(match_info.get("id") or match_info.get("match_id") or match_info.get("uid") or "")
        event_uid = str(match_info.get("event_uid") or match_info.get("event_id") or event_slug)
        rally_no = int(match_info.get("rally_no") or match_info.get("match_no") or 1)
        half_val = str(match_info.get("current_half") or current_half)
        home_obj = match_info.get("home_team") or match_info.get("team_home") or match_info.get("team_1") or {}
        away_obj = match_info.get("away_team") or match_info.get("team_away") or match_info.get("team_0") or {}
        team_id_a = str(home_obj.get("team_id") or home_obj.get("id") or match_info.get("home_team_id") or "")
        team_id_b = str(away_obj.get("team_id") or away_obj.get("id") or match_info.get("away_team_id") or "")
        name_a = str(home_obj.get("name") or home_obj.get("team_name") or match_info.get("home_name") or team_names["A"]).strip()
        name_b = str(away_obj.get("name") or away_obj.get("team_name") or match_info.get("away_name") or team_names["B"]).strip()

        with state_lock:
            aksimaya_config.update({"enabled": True, "base_url": base_url, "event_slug": event_slug, "lap": lap, "match_id": match_id, "event_uid": event_uid, "rally_no": rally_no, "current_half": half_val, "team_id_A": team_id_a, "team_id_B": team_id_b, "stat_catalog": catalog, "last_sync_status": f"Siap ({name_a} vs {name_b})"})
            match_data["current_half"] = half_val
            if name_a and name_b:
                team_names = {"A": name_a, "B": name_b}
                save_team_names_db(name_a, name_b)

        return jsonify({"status": "success", "message": f"Berhasil menarik jadwal: {name_a} vs {name_b}", "config": aksimaya_config, "team_names": team_names})
    except requests.exceptions.RequestException as err:
        return jsonify({"status": "error", "message": f"Gagal terhubung ke server API: {err}"}), 502

@app.route("/api/setup/half", methods=["POST"])
@admin_required
def update_match_half():
    global active_match_id
    half = str((request.get_json(silent=True) or {}).get("current_half", "1"))
    with state_lock:
        if str(match_data.get("current_half", "1")) != half:
            # Simpan data sebelumnya
            upsert_match_snapshot(is_auto=False, force_save=False)
            # buat id baru
            new_id = int(time.time() * 1000)
            active_match_id = (active_match_id + 1) if (active_match_id is not None and new_id <= active_match_id) else new_id
        aksimaya_config["current_half"], match_data["current_half"] = half, half
        updated_history = upsert_match_snapshot(is_auto=False, force_save=True)

    threading.Thread(target=push_stats_to_aksimaya, daemon=True).start()
    return jsonify({"status": "success", "current_half": half, "message": f"Aktif: Babak {half}", "history": updated_history})

# menjalankan server

if __name__ == "__main__": app.run(host="0.0.0.0", port=5000, debug=False)