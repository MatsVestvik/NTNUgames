#!/usr/bin/env python3
"""
Spillhjørnet - Multi-game HTTP Gateway Server
Mounts the main hub and modular games from the `games/` directory.
Zero external dependencies, designed for Raspberry Pi & lightweight hosting.
"""

from __future__ import annotations

import gzip
import json
import mimetypes
import os
import traceback
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Optional, Tuple

from games.kattfisking import KattfiskingAPI
from games.mer_eller_mindre import MerEllerMindreAPI
from games.geoguesser import GeoguesserAPI
from games.ordbombe import OrdbombeAPI
from games.party import PartyAPI
from games.sjakk import SjakkAPI
from games.korridorer import KorridorerAPI
from games.wavelength import WavelengthAPI
from games.turbosladd import TurbosladdAPI
from games.kuleregn import KuleregnAPI
from games.f1 import F1API
from games.bowling import BowlingAPI
from games.tennis import TennisAPI
from games.verdenskart import VerdenskartAPI
from games.Quiz import QuizAPI
from games.quizshow import QuizshowAPI
from games.skriverace import SkriveraceAPI

PORT = int(os.environ.get("PORT", "3000"))
HOST = os.environ.get("HOST", "0.0.0.0")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
HUB_DIR = os.path.join(BASE_DIR, "hub")
GAMES_DIR = os.path.join(BASE_DIR, "games")

DISABLED_GAMES = {"imposter", "fargekoden", "wavelength"}
PARTY_GAMES = {"ordbombe", "tegn_og_gjett", "sjakk", "korridorer", "turbosladd", "kuleregn", "f1", "verdenskart"}
LIVING_ROOM_GAMES = {"bowling", "tennis"}

mimetypes.add_type("font/ttf", ".ttf")
mimetypes.add_type("image/svg+xml", ".svg")


class GameGatewayHandler(BaseHTTPRequestHandler):
    server_version = "SpillhjornetPi/1.0"
    BLOCKED_EXTS = {
        ".py", ".pyc", ".pyo", ".db", ".sqlite", ".sqlite3", ".pdf",
        ".env", ".sh", ".service", ".yml", ".yaml", ".md", ".log", ".bak",
    }
    BLOCKED_FILENAMES = {"dockerfile", "docker-compose.yml", ".env", ".env.example", ".gitignore", "package.json", "package-lock.json"}

    def address_string(self) -> str:
        # Avoid slow reverse-DNS lookups on LAN/VPS
        return self.client_address[0]

    def log_message(self, fmt: str, *args: Any) -> None:
        # Quiet normal static requests, log warnings & errors
        if len(args) >= 2 and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)

    def _accepts_gzip(self) -> bool:
        return "gzip" in (self.headers.get("Accept-Encoding") or "").lower()

    def _send_json(self, data: Any, status: int = 200) -> None:
        try:
            body = json.dumps(data, ensure_ascii=False).encode("utf-8")
            use_gzip = len(body) >= 512 and self._accepts_gzip()
            if use_gzip:
                body = gzip.compress(body, compresslevel=5)
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            if use_gzip:
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Vary", "Accept-Encoding")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _read_json_body(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw)

    def do_HEAD(self) -> None:
        self.do_GET(head_only=True)

    def do_GET(self, head_only: bool = False) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        try:
            # Block disabled games APIs
            if any(path.startswith(f"/api/{g}/") for g in DISABLED_GAMES):
                return self._send_json({"error": "Dette spillet er deaktivert."}, status=404)

            # 1. Check Kattfisking API (legacy and namespaced paths)
            if path.startswith("/api/kattfisking/") or path in (
                "/api/daily",
                "/api/archive",
                "/api/practice",
                "/api/wiki-search",
                "/api/stats",
            ):
                res = KattfiskingAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 2. Check Mer eller Mindre API
            if path.startswith("/api/mer-eller-mindre/"):
                res = MerEllerMindreAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 3. Check Geoguesser API
            if path.startswith("/api/geoguesser/"):
                res = GeoguesserAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 4. Check Ordbombe API
            if path.startswith("/api/ordbombe/"):
                res = OrdbombeAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 5. Check Party, Tegn og Gjett, Imposter & Fargekoden API
            if (
                path.startswith("/api/party/")
                or path.startswith("/api/tegn-og-gjett/")
                or path.startswith("/api/imposter/")
                or path.startswith("/api/fargekoden/")
            ):
                res = PartyAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 6. Check Sjakk API
            if path.startswith("/api/sjakk/"):
                res = SjakkAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 7. Check Korridorer API
            if path.startswith("/api/korridorer/"):
                res = KorridorerAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 8. Check Wavelength API
            if path.startswith("/api/wavelength/"):
                res = WavelengthAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 9. Check Turbosladd API
            if path.startswith("/api/turbosladd/"):
                res = TurbosladdAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 10. Check Kuleregn API
            if path.startswith("/api/kuleregn/"):
                res = KuleregnAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 10b. Check F1 API
            if path.startswith("/api/f1/"):
                res = F1API.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 10c. Check Bowling & Tennis APIs (Wii-style party sports)
            if path.startswith("/api/bowling/"):
                res = BowlingAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            if path.startswith("/api/tennis/"):
                res = TennisAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 11. Check Verdenskart API
            if path.startswith("/api/verdenskart/"):
                res = VerdenskartAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 12. Check Quiz API
            if path.startswith("/api/quiz/"):
                res = QuizAPI.handle_get(path, query, headers=self.headers)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 12b. Check Quizshow API (Big-screen + phone quiz)
            if path.startswith("/api/quizshow/"):
                res = QuizshowAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 13. Check Skriverace API
            if path.startswith("/api/skriverace/"):
                res = SkriveraceAPI.handle_get(path, query)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 13. Static files
            self.serve_static(path, head_only=head_only, query=query)

        except Exception as exc:
            traceback.print_exc()
            self._send_json({"error": str(exc)}, status=500)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        try:
            # Block disabled games APIs
            if any(path.startswith(f"/api/{g}/") for g in DISABLED_GAMES):
                return self._send_json({"error": "Dette spillet er deaktivert."}, status=404)

            body = self._read_json_body()

            # 1. Check Kattfisking API
            if path.startswith("/api/kattfisking/") or path in (
                "/api/submit",
                "/api/curate",
                "/api/harvest",
            ):
                res = KattfiskingAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 2. Check Mer eller Mindre API
            if path.startswith("/api/mer-eller-mindre/"):
                res = MerEllerMindreAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 3. Check Geoguesser API
            if path.startswith("/api/geoguesser/"):
                res = GeoguesserAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 4. Check Ordbombe API
            if path.startswith("/api/ordbombe/"):
                res = OrdbombeAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 5. Check Party, Tegn og Gjett, Imposter & Fargekoden API
            if (
                path.startswith("/api/party/")
                or path.startswith("/api/tegn-og-gjett/")
                or path.startswith("/api/imposter/")
                or path.startswith("/api/fargekoden/")
            ):
                res = PartyAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 6. Check Sjakk API
            if path.startswith("/api/sjakk/"):
                res = SjakkAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 7. Check Korridorer API
            if path.startswith("/api/korridorer/"):
                res = KorridorerAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 8. Check Wavelength API
            if path.startswith("/api/wavelength/"):
                res = WavelengthAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 9. Check Turbosladd API
            if path.startswith("/api/turbosladd/"):
                res = TurbosladdAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 10. Check Kuleregn API
            if path.startswith("/api/kuleregn/"):
                res = KuleregnAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 10b. Check F1 API
            if path.startswith("/api/f1/"):
                res = F1API.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 10c. Check Bowling & Tennis APIs (Wii-style party sports)
            if path.startswith("/api/bowling/"):
                res = BowlingAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            if path.startswith("/api/tennis/"):
                res = TennisAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 11. Check Verdenskart API
            if path.startswith("/api/verdenskart/"):
                res = VerdenskartAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 12. Check Quiz API
            if path.startswith("/api/quiz/"):
                res = QuizAPI.handle_post(path, body, headers=self.headers)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 12b. Check Quizshow API (Big-screen + phone quiz)
            if path.startswith("/api/quizshow/"):
                res = QuizshowAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            # 13. Check Skriverace API
            if path.startswith("/api/skriverace/"):
                res = SkriveraceAPI.handle_post(path, body)
                if res:
                    return self._send_json(res[1], status=res[0])

            self._send_json({"error": "Endepunkt finnes ikke."}, status=404)

        except Exception as exc:
            traceback.print_exc()
            self._send_json({"error": str(exc)}, status=500)

    @classmethod
    def _is_blocked_path(cls, rel_path: str) -> bool:
        norm = rel_path.replace("\\", "/").strip("/")
        if not norm or norm == ".":
            return False
        parts = [p for p in norm.split("/") if p]
        for part in parts:
            if part.startswith(".") or part == "__pycache__":
                return True
        lower_parts = [p.lower() for p in parts]
        # Block direct access to Quiz question banks, PDFs, and server data folders
        if len(lower_parts) >= 2 and lower_parts[0] == "quiz" and lower_parts[1] in ("info", "data"):
            return True
        if len(lower_parts) >= 2 and lower_parts[0] == "quizshow" and lower_parts[1] in ("categories", "modes", "data"):
            return True
        if lower_parts[0] in ("data", "scratch"):
            return True
        fname = lower_parts[-1]
        if fname in cls.BLOCKED_FILENAMES:
            return True
        _, ext = os.path.splitext(fname)
        if ext in cls.BLOCKED_EXTS:
            return True
        return False

    def serve_static(
        self,
        req_path: str,
        head_only: bool = False,
        query: Optional[Dict[str, List[str]]] = None,
    ) -> None:
        safe_rel = os.path.normpath(req_path.lstrip("/"))
        if safe_rel.startswith("..") or self._is_blocked_path(safe_rel):
            self._send_json({"error": "Forbidden"}, status=403)
            return

        # Unified "Studere" alias: /studere/ serves games/Quiz/, /skriverace/ redirects to /studere/?mode=typeracer
        clean_lower = safe_rel.rstrip("/\\").lower()
        if clean_lower == "skriverace":
            qs_parts = []
            if query:
                for k, vals in query.items():
                    for v in vals:
                        qs_parts.append(f"{urllib.parse.quote(k)}={urllib.parse.quote(v)}")
            if not (query and "mode" in query):
                qs_parts.insert(0, "mode=typeracer")
            self.send_response(302)
            self.send_header("Location", "/studere/?" + "&".join(qs_parts))
            self.end_headers()
            return

        if clean_lower == "studere" or safe_rel.lower().startswith("studere/"):
            if clean_lower == "studere" and not req_path.endswith("/"):
                self.send_response(301)
                qs = f"?{self.path.split('?', 1)[1]}" if "?" in self.path else ""
                self.send_header("Location", f"/studere/{qs}")
                self.end_headers()
                return
            sub_after = safe_rel[len("studere"):].lstrip("/\\")
            safe_rel = f"Quiz/{sub_after}" if sub_after else "Quiz"
            req_path = f"/quiz/{sub_after}" if sub_after else "/quiz/"

        # Clean phone-join route: /quizshow/play -> games/quizshow/play.html
        if clean_lower == "quizshow/play":
            safe_rel = "quizshow/play.html"
            req_path = "/quizshow/play.html"

        # Clean unified party mobile controller routes -> /f1/controller.html
        if clean_lower in ("party/controller", "controller"):
            qs = f"?{self.path.split('?', 1)[1]}" if "?" in self.path else ""
            self.send_response(302)
            self.send_header("Location", f"/f1/controller.html{qs}")
            self.end_headers()
            return

        # Redirect disabled games to hub
        for disabled in DISABLED_GAMES:
            disabled_slug = disabled.replace("_", "-")
            clean_rel = safe_rel.rstrip("/\\")
            if (
                clean_rel == disabled
                or clean_rel == disabled_slug
                or safe_rel.startswith(disabled + "/")
                or safe_rel.startswith(disabled_slug + "/")
                or safe_rel.startswith(disabled + "\\")
                or safe_rel.startswith(disabled_slug + "\\")
            ):
                self.send_response(302)
                self.send_header("Location", "/")
                self.end_headers()
                return

        # Check if the request is for a specific game under games/<game_name>/
        game_names = [
            d for d in os.listdir(GAMES_DIR) if os.path.isdir(os.path.join(GAMES_DIR, d))
        ]

        full_path: Optional[str] = None

        for game in game_names:
            game_lower = game.lower()
            game_slug = game_lower.replace("_", "-")
            clean_rel = safe_rel.rstrip("/\\")
            clean_rel_lower = clean_rel.lower()
            safe_rel_lower = safe_rel.lower()
            matches_route = (clean_rel_lower == game_lower or clean_rel_lower == game_slug)
            starts_route = (
                safe_rel_lower.startswith(game_lower + "/")
                or safe_rel_lower.startswith(game_slug + "/")
                or safe_rel_lower.startswith(game_lower + "\\")
                or safe_rel_lower.startswith(game_slug + "\\")
            )

            is_party_game = (game_lower in PARTY_GAMES or game_slug in PARTY_GAMES)
            is_living_room_game = (game_lower in LIVING_ROOM_GAMES or game_slug in LIVING_ROOM_GAMES)
            query_lower = {k.lower(): v for k, v in query.items()} if query else {}
            has_room = bool(
                query_lower.get("room") or query_lower.get("code") or query_lower.get("roomcode")
            )

            if matches_route:
                # Living room sport games must be launched from Living Room Games
                if is_living_room_game and not has_room:
                    self.send_response(302)
                    self.send_header("Location", "/quizshow/")
                    self.end_headers()
                    return
                # Party games must be accessed with a room from the party lounge
                if is_party_game and not has_room:
                    self.send_response(302)
                    self.send_header("Location", f"/party/?game={game_slug}")
                    self.end_headers()
                    return

                if not req_path.endswith("/"):
                    self.send_response(301)
                    qs = f"?{self.path.split('?', 1)[1]}" if "?" in self.path else ""
                    self.send_header("Location", f"/{game_slug}/{qs}")
                    self.end_headers()
                    return
                full_path = os.path.join(GAMES_DIR, game, "index.html")
                break

            if starts_route:
                prefix_len = len(game_lower if safe_rel_lower.startswith(game_lower) else game_slug) + 1
                sub_rel = safe_rel[prefix_len:]

                # Direct request to index.html for a party game without room
                if is_party_game and sub_rel in ("", "index.html") and not has_room:
                    self.send_response(302)
                    self.send_header("Location", f"/party/?game={game_slug}")
                    self.end_headers()
                    return

                target = os.path.join(GAMES_DIR, game, sub_rel)
                if os.path.isdir(target):
                    target = os.path.join(target, "index.html")
                if os.path.isfile(target):
                    full_path = target
                    break

        # If not a game file, resolve from hub directory
        if not full_path:
            if safe_rel in ("", "."):
                candidate = os.path.join(HUB_DIR, "index.html")
            else:
                candidate = os.path.join(HUB_DIR, safe_rel)

            if os.path.isdir(candidate):
                candidate = os.path.join(candidate, "index.html")

            if os.path.isfile(candidate):
                full_path = candidate
            elif os.path.isfile(os.path.join(HUB_DIR, "assets", safe_rel)):
                full_path = os.path.join(HUB_DIR, "assets", safe_rel)
            elif os.path.isfile(os.path.join(HUB_DIR, "assets", "icons", safe_rel)):
                full_path = os.path.join(HUB_DIR, "assets", "icons", safe_rel)
            elif safe_rel.startswith("bomb/"):
                sub_bomb = safe_rel[len("bomb/"):]
                bomb_cand = os.path.join(GAMES_DIR, "ordbombe", "assets", "bomb", sub_bomb)
                if os.path.isfile(bomb_cand):
                    full_path = bomb_cand
                elif os.path.isfile(os.path.join(HUB_DIR, "assets", safe_rel)):
                    full_path = os.path.join(HUB_DIR, "assets", safe_rel)
                elif os.path.isfile(os.path.join(BASE_DIR, safe_rel)):
                    full_path = os.path.join(BASE_DIR, safe_rel)
                else:
                    self._send_json({"error": "Fil ikke funnet"}, status=404)
                    return
            elif safe_rel == "bil.png":
                ts_car = os.path.join(GAMES_DIR, "turbosladd", "bil.png")
                if os.path.isfile(ts_car):
                    full_path = ts_car
                elif os.path.isfile(os.path.join(HUB_DIR, "assets", "bil.png")):
                    full_path = os.path.join(HUB_DIR, "assets", "bil.png")
            elif (
                safe_rel == "body.png"
                or safe_rel.startswith("body/")
                or safe_rel.startswith("wheels/")
                or safe_rel.startswith("accessories/")
            ):
                car_cand = os.path.join(GAMES_DIR, "turbosladd", "assets", safe_rel)
                if os.path.isfile(car_cand):
                    full_path = car_cand
                elif os.path.isfile(os.path.join(BASE_DIR, safe_rel)):
                    full_path = os.path.join(BASE_DIR, safe_rel)
            elif safe_rel.startswith("character/"):
                char_cand = os.path.join(BASE_DIR, safe_rel)
                if os.path.isfile(char_cand):
                    full_path = char_cand
                else:
                    self._send_json({"error": "Fil ikke funnet"}, status=404)
                    return
            else:
                # Fallback to hub index.html for root SPA navigation
                hub_index = os.path.join(HUB_DIR, "index.html")
                if os.path.isfile(hub_index) and not safe_rel.startswith("api/"):
                    full_path = hub_index
                else:
                    self._send_json({"error": "Fil ikke funnet"}, status=404)
                    return

        # Final safety guard on resolved file path
        if self._is_blocked_path(os.path.relpath(full_path, BASE_DIR)):
            self._send_json({"error": "Forbidden"}, status=403)
            return

        ctype, _ = mimetypes.guess_type(full_path)
        if not ctype:
            ctype = "application/octet-stream"
        is_text_asset = ctype.startswith("text/") or ctype in (
            "application/javascript",
            "application/json",
            "image/svg+xml",
        )
        if ctype.startswith("text/") or ctype in (
            "application/javascript",
            "application/json",
        ):
            ctype += "; charset=utf-8"

        try:
            with open(full_path, "rb") as f:
                content = f.read()
        except OSError:
            self._send_json({"error": "Kunne ikke lese fil"}, status=500)
            return

        use_gzip = is_text_asset and len(content) >= 512 and self._accepts_gzip()
        if use_gzip:
            content = gzip.compress(content, compresslevel=5)

        self.send_response(200)
        self.send_header("Content-Type", ctype)
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Access-Control-Allow-Origin", "*")
        if full_path.endswith((".js", ".css", ".html")):
            self.send_header("Cache-Control", "no-cache, must-revalidate")
        elif full_path.endswith((".png", ".jpg", ".jpeg", ".webp", ".ico", ".svg", ".ttf", ".woff", ".woff2")):
            self.send_header("Cache-Control", "public, max-age=86400")
        self.end_headers()

        if not head_only:
            self.wfile.write(content)


def main() -> None:
    # Ensure Kattfisking database seed if needed
    KattfiskingAPI.seed_if_needed()

    try:
        server = ThreadingHTTPServer((HOST, PORT), GameGatewayHandler)
    except OSError as exc:
        if exc.errno == 98 or getattr(exc, "winerror", None) == 10048:
            print(f"\n❌ Port {PORT} er allerede i bruk!")
            print(f"👉 Serveren kjører antakeligvis allerede på http://localhost:{PORT}")
            print(f"   For å restarte:     ./start.sh restart")
            print(f"   For en annen port:  PORT={PORT + 1} ./start.sh\n")
            return
        raise

    print(f"🎮 NTNU Games kjører på http://{HOST}:{PORT}")
    print(f"   • Hub:          http://{HOST}:{PORT}/")
    print(f"   • Party Lobby:  http://{HOST}:{PORT}/party/ (Rom & multi-enhet)")
    print(f"   • Kattfisking:  http://{HOST}:{PORT}/kattfisking/")
    print(f"   • Mer/Mindre:   http://{HOST}:{PORT}/mer-eller-mindre/")
    print(f"   • Ordbombe:     http://{HOST}:{PORT}/ordbombe/ (Partyspill)")
    print(f"   • Sjakk:        http://{HOST}:{PORT}/sjakk/ (2 spillere)")
    print(f"   • Korridorer:   http://{HOST}:{PORT}/korridorer/ (2-4 spillere)")
    print(f"   • Turbosladd:   http://{HOST}:{PORT}/turbosladd/ (1-16 spillere)")
    print(f"   • Stridsvogn:   http://{HOST}:{PORT}/kuleregn/ (1-16 spillere)")
    print(f"   • F1:           http://{HOST}:{PORT}/f1/ (Førstepersons 3D F1 + Mobilratt)")
    print(f"   • Bowling:      http://{HOST}:{PORT}/bowling/ (Wii-stil Bowling + Mobilkontroll)")
    print(f"   • Tennis:       http://{HOST}:{PORT}/tennis/ (Wii-stil Tennis + Mobilracket)")
    print(f"   • Verdenskart:  http://{HOST}:{PORT}/verdenskart/ (1-16 spillere)")
    print(f"   • Studere:      http://{HOST}:{PORT}/studere/ (Quiz, Skriverace & Kombo)")
    print(f"   • Quizshow:     http://{HOST}:{PORT}/quizshow/ (Jeopardy & Bezzerwizzer + Mobil)")
    print(f"   • NTNU guesser: http://{HOST}:{PORT}/geoguesser/ (under utvikling)\n")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nAvslutter NTNU Games...")
        server.server_close()


if __name__ == "__main__":
    main()
