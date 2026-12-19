"""Waga Xiaomi S400 -> Licznik Kalorii (uruchamiane w WSL, nie jest częścią PWA).

  python3 push_waga.py            pobiera pomiary z Xiaomi i dopisuje nowe do Firestore
  python3 push_waga.py --podglad  niczego nie pobiera ani nie zapisuje, tylko pokazuje zmiany
  python3 push_waga.py --test     samosprawdzenie logiki

Pliki w ~/scaleconnect: scaleconnect, waga.csv, firebase-waga.json (chmod 600, NIGDY w repo):
  {"apiKey": "", "projectId": "", "uid": "", "email": "", "password": ""}
  uid = konto Google właściciela danych; email/password = osobne konto tylko do wagi.
"""
import csv
import json
import math
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

FOLDER = Path.home() / "scaleconnect"
OSOBA = "K"           # kolumna User w CSV; waga obsługuje wiele osób
ALARM_PO_DNIACH = 7   # bywają zwykłe przerwy do 5 dni
MSG_EXE = "/mnt/c/Windows/System32/msg.exe"


def liczba(tekst, maks):
    """Zaokrąglenie do 0,1 jak w aplikacji; None gdy brak lub bez sensu."""
    try:
        v = float(tekst)
    except (TypeError, ValueError):
        return None
    return math.floor(v * 10 + 0.5) / 10 if 0 < v <= maks else None


def czas_utc(data):
    """Czas lokalny z CSV -> format JS toISOString(), bo aplikacja porównuje updatedAt jako tekst."""
    t = datetime.strptime(data, "%Y-%m-%d %H:%M:%S").astimezone(timezone.utc)
    return t.strftime("%Y-%m-%dT%H:%M:%S.000Z")


def wybierz_dzienne(wiersze):
    """Jeden pomiar na dzień: pierwszy z impedancją, a gdy takiego nie ma - pierwszy."""
    dni = {}
    for w in sorted(wiersze, key=lambda w: w["Date"]):
        kg = liczba(w["Weight"], 500)
        if w["User"] != OSOBA or kg is None:
            continue
        rek = {"kg": kg, "updatedAt": czas_utc(w["Date"])}
        smm, bf = liczba(w["SkeletalMuscleMass"], 200), liczba(w["BodyFat"], 100)
        if smm is not None:
            rek["smm"] = smm
        if bf is not None:
            rek["bf"] = bf
        dzien = w["Date"][:10]
        if dzien not in dni or ("bf" in rek and "bf" not in dni[dzien]):
            dni[dzien] = rek
    return dni


def do_wyslania(dni, chmura):
    """Ta sama reguła co mergeMaps w storage.js: wygrywa nowszy updatedAt (także nagrobek)."""
    return {d: r for d, r in dni.items()
            if d not in chmura or r["updatedAt"] > chmura[d].get("updatedAt", "")}


def zapytanie(url, dane=None, token=None, metoda=None):
    req = urllib.request.Request(url, method=metoda, data=None if dane is None else json.dumps(dane).encode())
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=30) as odp:
            return json.load(odp)
    except urllib.error.HTTPError as e:
        try:
            powod = json.load(e)["error"]["message"]
        except (ValueError, KeyError, TypeError):
            powod = "brak opisu"
        blad = RuntimeError(f"Firebase HTTP {e.code}: {powod}")
        blad.kod = e.code
        raise blad from None  # bez adresu URL w komunikacie


def zaloguj(cfg):
    url = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + cfg["apiKey"]
    return zapytanie(url, {"email": cfg["email"], "password": cfg["password"], "returnSecureToken": True})["idToken"]


def adres(cfg):
    return (f"https://firestore.googleapis.com/v1/projects/{cfg['projectId']}"
            f"/databases/(default)/documents/users/{cfg['uid']}/meta/weights")


def pobierz_chmure(cfg, token):
    """Zwraca ({dzień: {updatedAt, deleted}}, updateTime dokumentu lub None gdy go nie ma)."""
    try:
        dok = zapytanie(adres(cfg), token=token)
    except RuntimeError as e:
        if e.kod == 404:
            return {}, None
        raise
    mapa = dok.get("fields", {}).get("map", {}).get("mapValue", {}).get("fields", {})
    chmura = {}
    for dzien, r in mapa.items():
        pola = r.get("mapValue", {}).get("fields", {})
        chmura[dzien] = {"updatedAt": pola.get("updatedAt", {}).get("stringValue", ""),
                         "deleted": pola.get("deleted", {}).get("booleanValue", False)}
    return chmura, dok["updateTime"]


def zapis(nowe, wersja):
    """(parametry, treść) PATCH-a: maska obejmuje tylko wysyłane dni, reszta mapy zostaje nietknięta."""
    param = [("updateMask.fieldPaths", f"map.`{d}`") for d in nowe]
    # dokument zmieniony od odczytu (np. przez telefon) -> błąd zamiast nadpisania; następny przebieg ponowi
    param.append(("currentDocument.updateTime", wersja) if wersja else ("currentDocument.exists", "false"))
    pola = {d: {"mapValue": {"fields": {
        k: {"stringValue": v} if k == "updatedAt" else {"doubleValue": v} for k, v in r.items()}}}
        for d, r in nowe.items()}
    return param, {"fields": {"map": {"mapValue": {"fields": pola}}}}


def pobierz_z_xiaomi():
    p = subprocess.run(["./scaleconnect"], cwd=FOLDER, capture_output=True, text=True, timeout=300)
    # scaleconnect 0.4.1 kończy się kodem 0 także po błędzie - trzeba czytać komunikaty
    if p.returncode or "error" in (p.stdout + p.stderr).lower():
        raise RuntimeError("Pobieranie z Xiaomi nie powiodło się. Jeśli wygasł token, uruchom w WSL: "
                           "python3 ~/xiaomi_2fa.py")


def alarm(tekst):
    """Okienko Windows, najwyżej raz na dobę."""
    znacznik = FOLDER / ".alarm_wagi"
    if znacznik.exists() and time.time() - znacznik.stat().st_mtime < 86400:
        return
    try:
        # polskie znaki psują się między WSL a msg.exe
        ascii_ = tekst.translate(str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ"))
        subprocess.run([MSG_EXE, "*", "Waga -> Licznik Kalorii: " + ascii_], timeout=30, check=True)
        znacznik.touch()
    except (OSError, subprocess.SubprocessError) as e:
        print("Nie udało się pokazać powiadomienia:", e, file=sys.stderr)


def main(podglad):
    blad_xiaomi = None
    if not podglad:
        try:
            pobierz_z_xiaomi()
        except (OSError, RuntimeError, subprocess.SubprocessError) as e:
            blad_xiaomi = e  # to, co już jest w CSV, i tak warto dosłać
    with open(FOLDER / "waga.csv", newline="", encoding="utf-8") as f:
        dni = wybierz_dzienne(csv.DictReader(f))
    if not dni:
        raise RuntimeError(f"Brak pomiarów osoby {OSOBA} w waga.csv")

    plik = FOLDER / "firebase-waga.json"
    cfg = json.loads(plik.read_text(encoding="utf-8")) if plik.exists() else {}
    gotowe = all(cfg.get(k) for k in ("apiKey", "projectId", "uid", "email", "password"))
    if not gotowe and not podglad:
        raise RuntimeError("Uzupełnij ~/scaleconnect/firebase-waga.json")
    chmura, wersja, token = {}, None, None
    if gotowe:
        token = zaloguj(cfg)
        chmura, wersja = pobierz_chmure(cfg, token)
    nowe = do_wyslania(dni, chmura)

    if podglad:
        for d, r in nowe.items():
            stan = "NADPISZE starszy wpis" if d in chmura else "nowy"
            print(d, f"{r['kg']} kg", f"SMM {r.get('smm', '-')}", f"PBF {r.get('bf', '-')}", r["updatedAt"], stan)
        print(f"Dni w CSV: {len(dni)}, do wysłania: {len(nowe)}, zostaje wersja z chmury: {len(dni) - len(nowe)}")
        print("PODGLĄD - nic nie zapisano." + ("" if gotowe else " Bez porównania z chmurą (brak konfiguracji)."))
        return
    if nowe:
        param, tresc = zapis(nowe, wersja)
        zapytanie(adres(cfg) + "?" + urllib.parse.urlencode(param), tresc, token, "PATCH")
    print(f"Wysłano dni: {len(nowe)}")

    if blad_xiaomi:
        raise RuntimeError(str(blad_xiaomi))
    if datetime.now() - datetime.strptime(max(dni), "%Y-%m-%d") > timedelta(days=ALARM_PO_DNIACH + 1):
        raise RuntimeError(f"Ostatni pomiar jest z {max(dni)}. Otwórz Mi Home, żeby wysłać ważenia.")


def test():
    import os
    os.environ["TZ"] = "Europe/Warsaw"
    time.tzset()

    def w(data, kg, bf="", smm="", kto="K"):
        return {"Date": data, "Weight": kg, "BodyFat": bf, "SkeletalMuscleMass": smm, "User": kto}

    assert czas_utc("2026-10-21 06:55:46") == "2026-10-21T04:55:46.000Z"  # czas letni
    assert czas_utc("2026-12-19 07:16:53") == "2026-12-19T06:16:53.000Z"  # zimowy
    dni = wybierz_dzienne([
        w("2026-10-21 20:00:00", "78.00", "17.00", "37.00"),
        w("2026-10-21 06:00:00", "77.25"),
        w("2026-10-21 06:05:00", "77.20", "16.80", "37.80"),
        w("2026-10-21 05:00:00", "60.00", "25.00", "25.00", "Inna"),
        w("2026-10-22 06:00:00", "77.25"),
        w("2026-10-23 06:00:00", "0"),
    ])
    assert dni == {
        "2026-10-21": {"kg": 77.2, "smm": 37.8, "bf": 16.8, "updatedAt": "2026-10-21T04:05:00.000Z"},
        "2026-10-22": {"kg": 77.3, "updatedAt": "2026-10-22T04:00:00.000Z"},
    }, dni
    reczny = {"updatedAt": "2026-10-21T10:00:00.000Z"}
    assert list(do_wyslania(dni, {"2026-10-21": reczny})) == ["2026-10-22"]
    assert list(do_wyslania(dni, {"2026-10-21": {**reczny, "deleted": True}})) == ["2026-10-22"]
    assert len(do_wyslania(dni, {"2026-10-21": {"updatedAt": ""}})) == 2
    juz = {d: {"updatedAt": r["updatedAt"]} for d, r in dni.items()}
    assert do_wyslania(dni, juz) == {}  # drugi przebieg = zero zapisów
    param, tresc = zapis({"2026-10-22": dni["2026-10-22"]}, "v1")
    assert param == [("updateMask.fieldPaths", "map.`2026-10-22`"), ("currentDocument.updateTime", "v1")]
    assert list(tresc["fields"]["map"]["mapValue"]["fields"]) == ["2026-10-22"]
    print("Test OK")


if __name__ == "__main__":
    if "--test" in sys.argv:
        test()
        sys.exit()
    podglad_ = "--podglad" in sys.argv
    try:
        main(podglad_)
    except Exception as e:  # zadanie w tle: każda awaria ma być widoczna
        print("BŁĄD:", e, file=sys.stderr)
        if not podglad_:
            alarm(str(e))
        sys.exit(1)
