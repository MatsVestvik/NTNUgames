/**
 * Party Lounge & Multi-Device Lobby Client
 */

(() => {
  "use strict";

  const MONS = [
    { id: "charbear", name: "Charbear", img: "/assets/mons/charbear.png" },
    { id: "jormundgandr", name: "Jørmungandr", img: "/assets/mons/jormundgandr.png" },
    { id: "pixiu", name: "Pixiu", img: "/assets/mons/pixiu.png" },
    { id: "squitonkey", name: "Squitonkey", img: "/assets/mons/squitonkey.png" },
    { id: "tanuki", name: "Tanuki", img: "/assets/mons/tanuki.png" },
    { id: "totter", name: "Totter", img: "/assets/mons/totter.png" },
  ];

  function getMonImg(avatar) {
    if (window.CharacterCreator && typeof window.CharacterCreator.getAvatarImgSrc === "function") {
      try {
        const src = window.CharacterCreator.getAvatarImgSrc(avatar);
        if (src) return src;
      } catch (e) {
        console.warn("CharacterCreator getAvatarImgSrc failed:", e);
      }
    }
    if (!avatar) return "/assets/mons/charbear.png";
    if (avatar.startsWith("/") || avatar.startsWith("data:") || avatar.endsWith(".png")) return avatar;
    const found = MONS.find(m => m.id === avatar);
    return found ? found.img : `/assets/mons/${avatar}.png`;
  }

  function renderAvatarHtml(avatar, extraClass = "") {
    const src = getMonImg(avatar);
    return `<img src="${src}" alt="Partyfigur" class="player-mon-img ${extraClass}" />`;
  }

  function replaceColorInAvatar(avatar, newHex) {
    if (!newHex) return avatar;
    const cleanHex = newHex.replace("#", "").toLowerCase();
    if (!avatar || !avatar.startsWith("char:")) {
      return `char:h1:c_${cleanHex}:r1:e1:m1`;
    }
    const parts = avatar.slice(5).split(":");
    let hasColor = false;
    const newParts = parts.map((p) => {
      if (p.startsWith("c_") || (p.startsWith("c") && !p.startsWith("char"))) {
        hasColor = true;
        return `c_${cleanHex}`;
      }
      return p;
    });
    if (!hasColor) newParts.splice(1, 0, `c_${cleanHex}`);
    return "char:" + newParts.join(":");
  }

  const getInitialAvatar = () => {
    if (window.CharacterCreator && typeof window.CharacterCreator.getSavedConfigString === "function") {
      return window.CharacterCreator.getSavedConfigString();
    }
    return "char:h1:c_ffd166:r3:e1:m1";
  };

  // State
  const state = {
    roomCode: null,
    hostToken: null,
    playerId: null,
    playerName: null,
    avatar: getInitialAvatar(),
    isHost: false,
    version: -1,
    pollTimer: null,
    isPolling: false,
    hasRenderedLobby: false,
    lastPlayersKey: null,
    lastPhoneSig: null,
    lastRoomData: null,
    activePlayModeFilter: "all",
    phoneModalMode: "room",
    phoneModalTargetPlayerId: null,
    phoneModalTargetPlayerName: null,
    pendingAvatar: null,
    pendingDataUrl: null,
    pendingCfg: null,
    avatarDebounceTimer: null,
    lastAvatarChangeTime: 0,
  };

  // Elements
  const el = {
    headerBackLink: document.getElementById("headerBackLink"),
    viewEntry: document.getElementById("viewEntry"),
    viewLobby: document.getElementById("viewLobby"),

    roomCodeDisplay: document.getElementById("roomCodeDisplay"),
    domainHostDisplay: document.getElementById("domainHostDisplay"),
    btnCopyLink: document.getElementById("btnCopyLink"),
    playersCountNum: document.getElementById("playersCountNum"),
    hostHint: document.getElementById("hostHint"),
    playersGrid: document.getElementById("playersGrid"),
    sectionGameSelector: document.getElementById("sectionGameSelector"),
    playerWaitingBox: document.getElementById("playerWaitingBox"),
    btnLeaveRoom: document.getElementById("btnLeaveRoom"),
    btnToggleReady: document.getElementById("btnToggleReady"),
    btnConfirmAvatar: document.getElementById("btnConfirmAvatar"),
    connStatusPill: document.getElementById("connStatusPill"),
    connStatusText: document.getElementById("connStatusText"),
    phoneCtrlStatus: document.getElementById("phoneCtrlStatus"),
    connectedPhonesBar: document.getElementById("connectedPhonesBar"),
    btnOpenRoomPhoneQr: document.getElementById("btnOpenRoomPhoneQr"),
    btnOpenPhonePair: document.getElementById("btnOpenPhonePair"),
    modalPhonePair: document.getElementById("modalPhonePair"),
    btnClosePhoneModal: document.getElementById("btnClosePhoneModal"),
    tabModalRoomQr: document.getElementById("tabModalRoomQr"),
    tabModalPersonalPair: document.getElementById("tabModalPersonalPair"),
    phoneModalTitle: document.getElementById("phoneModalTitle"),
    phoneModalDesc: document.getElementById("phoneModalDesc"),
    phoneQrWrap: document.getElementById("phoneQrWrap"),
    phonePairCodeLabel: document.getElementById("phonePairCodeLabel"),
    phonePairCode: document.getElementById("phonePairCode"),
    phonePairStatusLabel: document.getElementById("phonePairStatusLabel"),
    phoneModalStatus: document.getElementById("phoneModalStatus"),
    phonePairUrl: document.getElementById("phonePairUrl"),
    btnCopyPhoneUrl: document.getElementById("btnCopyPhoneUrl"),
    phoneDisconnectWrap: document.getElementById("phoneDisconnectWrap"),
    btnDisconnectPhone: document.getElementById("btnDisconnectPhone"),
    gameModeFilterBar: document.getElementById("gameModeFilterBar"),
    playModeHint: document.getElementById("playModeHint"),
  };

  let lobbyWidget = null;
  let isSyncingAvatar = false;

  function showToast(msg) {
    let toast = document.getElementById("partyToast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "partyToast";
      toast.className = "party-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.classList.remove("show");
    }, 3200);
  }

  function updateHeaderBackButton() {
    if (!el.headerBackLink) return;
    if (state.roomCode) {
      el.headerBackLink.textContent = "‹ Forlat rommet";
      el.headerBackLink.href = "/party/";
      el.headerBackLink.title = "Forlat party-rommet";
      el.headerBackLink.classList.add("is-leave-btn");
    } else {
      el.headerBackLink.textContent = "‹ Hub";
      el.headerBackLink.href = "/";
      el.headerBackLink.title = "Tilbake til Hub";
      el.headerBackLink.classList.remove("is-leave-btn");
    }
  }

  // Display domain host in instructions
  if (el.domainHostDisplay) {
    el.domainHostDisplay.textContent = `${window.location.host}/party/`;
  }

  function saveSession() {
    sessionStorage.setItem("party_room_code", state.roomCode || "");
    sessionStorage.setItem("party_player_id", state.playerId || "");
    sessionStorage.setItem("party_player_name", state.playerName || "");
    sessionStorage.setItem("party_avatar", state.avatar || "");
    try {
      localStorage.setItem("party_room_code", state.roomCode || "");
      localStorage.setItem("party_player_id", state.playerId || "");
      localStorage.setItem("party_player_name", state.playerName || "");
      localStorage.setItem("party_avatar", state.avatar || "");
      localStorage.setItem("party_character", state.avatar || "");
    } catch (_) {}
    if (state.hostToken) {
      sessionStorage.setItem("party_host_token", state.hostToken);
    } else {
      sessionStorage.removeItem("party_host_token");
    }
  }

  function loadSession() {
    const urlCode = (codeParam && codeParam.length === 4) ? codeParam : "";
    const storedCode = sessionStorage.getItem("party_room_code") || localStorage.getItem("party_room_code");
    const code = urlCode || storedCode;

    // Check if stored credentials belong to the same room
    const isSameRoom = !urlCode || !storedCode || (urlCode === storedCode);

    const pId = playerParam || (isSameRoom ? (sessionStorage.getItem("party_player_id") || localStorage.getItem("party_player_id")) : "");
    const hToken = hostTokenParam || (isSameRoom ? (sessionStorage.getItem("party_host_token") || localStorage.getItem("party_host_token")) : "");
    const pName = sessionStorage.getItem("party_player_name") || localStorage.getItem("party_player_name") || localStorage.getItem("spillhjornet_player_name");
    const av = sessionStorage.getItem("party_avatar") || localStorage.getItem("party_avatar");

    if (code && pId) {
      state.roomCode = code;
      state.playerId = pId;
      state.playerName = pName || "Spiller";
      state.avatar = av || getInitialAvatar();
      state.hostToken = hToken || null;
      state.isHost = Boolean(hToken);
      saveSession();
      return true;
    }
    return false;
  }

  function enterEntryView(prefillCode = "") {
    stopPolling();
    document.body.classList.remove("party-in-lobby");
    if (el.viewLobby) el.viewLobby.classList.add("hidden");
    if (el.viewEntry) el.viewEntry.classList.remove("hidden");
    if (el.connStatusPill) el.connStatusPill.classList.add("hidden");
    updateHeaderBackButton();

    const deck = document.getElementById("partyEntryDeck");
    if (deck && window.PartyConnect && typeof window.PartyConnect.mountOnlinePanel === "function") {
      const gameParam = (new URLSearchParams(window.location.search).get("game") || "").trim();
      if (gameParam) {
        sessionStorage.setItem("party_preferred_game", gameParam);
      }
      if (!deck.querySelector("#btnCreatePartyRoom")) {
        window.PartyConnect.mountOnlinePanel(deck, gameParam ? { gameId: gameParam } : {});
      }
      if (prefillCode) {
        const codeInput = deck.querySelector("#inputPartyRoomCode");
        if (codeInput) codeInput.value = prefillCode;
      }
    }
  }

  function enterLobbyView() {
    state.hasRenderedLobby = false;
    state.lastPlayersKey = null;
    state.version = -1;
    document.body.classList.add("party-in-lobby");
    if (el.viewEntry) el.viewEntry.classList.add("hidden");
    if (el.viewLobby) el.viewLobby.classList.remove("hidden");
    if (el.connStatusPill) el.connStatusPill.classList.remove("hidden");
    updateHeaderBackButton();

    el.roomCodeDisplay.textContent = state.roomCode;
    el.hostHint.textContent = state.isHost ? "Du er vert" : `Tilkoblet som ${state.playerName}`;

    renderHostVsGuestUI(state.isHost);

    // Update URL without reloading
    const newUrl = `${window.location.pathname}?code=${state.roomCode}`;
    history.replaceState(null, "", newUrl);

    initLobbyCustomizer();
    // Immediately notify server that we are back in the lounge and ready
    if (state.roomCode && state.playerId) {
      fetch("/api/party/ready", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          playerId: state.playerId,
        }),
      }).catch(() => {});
    }
    startPolling();

    // If navigated from a specific game, highlight that game in the catalog for the host
    const preferredGame = (new URLSearchParams(window.location.search).get("game") || sessionStorage.getItem("party_preferred_game") || "").trim().toLowerCase();
    if (preferredGame) {
      sessionStorage.removeItem("party_preferred_game");
      setTimeout(() => {
        const gameCardMap = {
          bowling: "gameCardBowling",
          tennis: "gameCardTennis",
          kuleregn: "gameCardKuleregn",
          f1: "gameCardF1",
          turbosladd: "gameCardTurbosladd",
          ordbombe: "gameCardOrdbombe",
          tegn_og_gjett: "gameCardTegnOgGjett",
          sjakk: "gameCardSjakk",
          korridorer: "gameCardKorridorer",
          verdenskart: "gameCardVerdenskart",
        };
        const cardId = gameCardMap[preferredGame];
        const cardEl = cardId ? document.getElementById(cardId) : null;
        if (cardEl) {
          cardEl.scrollIntoView({ behavior: "smooth", block: "center" });
          cardEl.style.boxShadow = "0 0 28px rgba(251, 133, 0, 0.75)";
          cardEl.style.borderColor = "#fb8500";
        }
      }, 400);
    }
  }

  function updateMyPlayerAvatarInGrid(encoded, dataUrl) {
    if (!el.playersGrid) return;
    const meTile = el.playersGrid.querySelector(".player-tile.is-me");
    if (meTile) {
      const img = meTile.querySelector(".player-mon-img");
      if (img) {
        const nextSrc = dataUrl || getMonImg(encoded);
        if (nextSrc && img.src !== nextSrc) {
          img.src = nextSrc;
        }
      }
    }
  }

  async function confirmAvatarChanges(encoded = null, dataUrl = null, cfg = null) {
    const avToSend = encoded || state.pendingAvatar || state.avatar;
    if (!avToSend || !state.roomCode || !state.playerId || isSyncingAvatar) return;

    if (state.avatarDebounceTimer) {
      clearTimeout(state.avatarDebounceTimer);
      state.avatarDebounceTimer = null;
    }

    isSyncingAvatar = true;

    try {
      const resp = await fetch("/api/party/update-avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          playerId: state.playerId,
          avatar: avToSend,
        }),
      });

      const data = await resp.json();
      if (!data.ok) {
        if (data.error) {
          showToast(data.error);
        }
        if (state.lastRoomData && Array.isArray(state.lastRoomData.players)) {
          const me = state.lastRoomData.players.find((p) => p.id === state.playerId);
          if (me && me.avatar && me.avatar !== state.avatar) {
            state.avatar = me.avatar;
            state.pendingAvatar = null;
            state.pendingDataUrl = null;
            state.pendingCfg = null;
            saveSession();
            if (lobbyWidget && typeof lobbyWidget.setConfig === "function") {
              lobbyWidget.setConfig(me.avatar, true);
            }
            state.lastPlayersKey = null;
            updateLobbyUI(state.lastRoomData);
          }
        }
        throw new Error(data.error || "Kunne ikke lagre figuren.");
      } else {
        const finalAv = data.avatar || avToSend;
        state.avatar = finalAv;
        const savedCfg = cfg || state.pendingCfg;
        const savedDataUrl = dataUrl || state.pendingDataUrl;
        state.pendingAvatar = null;
        state.pendingDataUrl = null;
        state.pendingCfg = null;
        state.lastAvatarChangeTime = Date.now();
        saveSession();

        try {
          localStorage.setItem("party_avatar", finalAv);
          localStorage.setItem("party_character", finalAv);
          if (savedCfg && window.CharacterCreator && typeof window.CharacterCreator.saveCharacter === "function") {
            window.CharacterCreator.saveCharacter(savedCfg, savedDataUrl, lobbyWidget ? lobbyWidget.widgetId : "lobbyWidget");
          }
        } catch (_) {}

        if (state.lastRoomData && Array.isArray(state.lastRoomData.players)) {
          const me = state.lastRoomData.players.find((p) => p.id === state.playerId);
          if (me) {
            me.avatar = finalAv;
            if (data.color) me.color = data.color;
          }
        }

        state.lastPlayersKey = null;
        if (state.lastRoomData) {
          updateLobbyUI(state.lastRoomData);
        }

        updateMyPlayerAvatarInGrid(finalAv, savedDataUrl);
        showToast("Figur lagret!");
        return finalAv;
      }
    } catch (err) {
      console.warn("Avatar sync error:", err);
      throw err;
    } finally {
      isSyncingAvatar = false;
    }
  }

  function initLobbyCustomizer() {
    const lobbyContainer = document.getElementById("skribblCustomizerLobby");
    if (!window.CharacterCreator || !lobbyContainer) return;
    if (lobbyWidget) return;

    let hasInitialized = false;
    lobbyWidget = window.CharacterCreator.renderSkribblWidget(lobbyContainer, {
      initialConfig: state.avatar,
      showRandomize: false,
      showConfirmButton: true,
      autoSave: false, // Only update full avatar when user explicitly clicks "Lagre figur"
      onColorSelect: async (colorHex) => {
        if (!state.roomCode || !state.playerId) return true;
        try {
          const resp = await fetch("/api/party/claim-color", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              roomCode: state.roomCode,
              playerId: state.playerId,
              color: colorHex,
            }),
          });
          const data = await resp.json();
          if (!resp.ok || !data.ok) {
            showToast(data.error || "Fargen er allerede tatt av en annen spiller!");
            if (lobbyWidget && typeof lobbyWidget.setDisabledColors === "function") {
              const cur = lobbyWidget.getDisabledColors ? lobbyWidget.getDisabledColors() : {};
              cur[colorHex.toLowerCase()] = data.takenBy || "en annen spiller";
              lobbyWidget.setDisabledColors(cur);
            }
            return false;
          }

          // Successfully claimed color on server!
          const claimedHex = (data.color || colorHex).toLowerCase();
          state.avatar = replaceColorInAvatar(state.avatar, claimedHex);
          if (state.pendingAvatar) {
            state.pendingAvatar = replaceColorInAvatar(state.pendingAvatar, claimedHex);
          }
          saveSession();
          try {
            localStorage.setItem("party_avatar", state.avatar);
            localStorage.setItem("party_character", state.avatar);
          } catch (_) {}

          if (state.lastRoomData && Array.isArray(state.lastRoomData.players)) {
            const me = state.lastRoomData.players.find((p) => p.id === state.playerId);
            if (me) {
              me.color = claimedHex;
              me.avatar = state.avatar;
            }
          }
          updateMyPlayerAvatarInGrid(state.avatar);
          return true;
        } catch (err) {
          console.warn("Feil ved reservasjon av farge:", err);
          return false;
        }
      },
      onChange: (encoded, dataUrl, cfg, isUserAction) => {
        if (!hasInitialized) {
          hasInitialized = true;
          return;
        }
        if (isUserAction === false) {
          return;
        }

        // Keep in memory for customizer preview, but DO NOT update lobby grid or server until user clicks Save!
        state.pendingAvatar = encoded;
        state.pendingDataUrl = dataUrl;
        state.pendingCfg = cfg;
        state.lastAvatarChangeTime = Date.now();
      },
      onConfirm: async (encoded, dataUrl, cfg) => {
        return await confirmAvatarChanges(encoded, dataUrl, cfg);
      },
    });
  }

  // Polling loop to sync room state in real-time
  function startPolling() {
    if (state.isPolling) return;
    state.isPolling = true;

    async function poll() {
      if (!state.roomCode || !state.playerId) return;

      try {
        const url = `/api/party/state?code=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.playerId)}&v=${state.version}&inLounge=1`;
        const resp = await fetch(url);

        if (resp.status === 404) {
          // Room expired or deleted
          leaveRoom();
          return;
        }

        const data = await resp.json();
        if (data.ok) {
          if (data.kicked) {
            stopPolling();
            if (lobbyWidget) {
              lobbyWidget.destroy();
              lobbyWidget = null;
            }
            sessionStorage.clear();
            try {
              localStorage.removeItem("party_room_code");
              localStorage.removeItem("party_player_id");
              localStorage.removeItem("party_host_token");
              localStorage.removeItem("party_preferred_game");
              localStorage.removeItem("party_just_left");
            } catch (_) {}
            state.roomCode = null;
            state.hostToken = null;
            state.playerId = null;
            state.isHost = false;
            showToast("Du ble fjernet fra party-rommet av verten.");
            setTimeout(() => {
              window.location.replace("/");
            }, 800);
            return;
          }

          if (!data.me && state.roomCode) {
            // Attempt to re-register player in the room instead of immediately kicking them
            try {
              const reJoinResp = await fetch("/api/party/join", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  roomCode: state.roomCode,
                  playerName: state.playerName,
                  avatar: state.avatar,
                  playerId: state.playerId,
                }),
              });
              const reJoinData = await reJoinResp.json();
              if (reJoinData && reJoinData.ok) {
                state.playerId = reJoinData.playerId;
                saveSession();
              }
            } catch (_) {}
          }

          const hasVersionChanged = (data.version !== state.version);
          state.version = data.version;
          state.isHost = Boolean(data.isHost);
          if (data.isHost && data.hostToken) {
            state.hostToken = data.hostToken;
            sessionStorage.setItem("party_host_token", data.hostToken);
            if (window.PartyBridge) {
              window.PartyBridge.saveSession({ hostToken: data.hostToken });
            }
          }

          // Follow the host immediately whenever a new game is launched (unless this guest
          // explicitly left this exact launchSeq early and is waiting for the next launch).
          const dismissedSeq = Number(sessionStorage.getItem("party_dismissed_launch_seq") || 0);
          const launchSeq = Number(data.launchSeq || 0);
          if (!data.currentGame) {
            sessionStorage.removeItem("party_just_left");
            sessionStorage.removeItem("party_dismissed_launch_seq");
          }

          const shouldRedirectToGame = Boolean(
            data.currentGame
            && data.gameUrl
            && (!dismissedSeq || launchSeq > dismissedSeq)
          );

          if (shouldRedirectToGame) {
            sessionStorage.removeItem("party_dismissed_launch_seq");
            sessionStorage.removeItem("party_just_left");
            window.location.href = data.gameUrl;
            return;
          }

          // Update live mobile controller indicators on every poll
          const connectedPhones = Array.isArray(data.connectedPhones) ? data.connectedPhones : [];
          const phoneSig = JSON.stringify({
            me: Boolean(data.phoneControllerConnected),
            phones: connectedPhones.map((c) => [c.playerId, c.name, c.color]),
            players: (data.players || []).map((p) => [p.id, Boolean(p.phoneConnected), Boolean(p.joinedViaPhone), p.avatar, p.color]),
          });
          const phoneChanged = phoneSig !== state.lastPhoneSig;
          state.lastPhoneSig = phoneSig;
          updatePhoneStatusUi(Boolean(data.phoneControllerConnected), connectedPhones);

          // Re-render when room version, phone connections, or avatars change
          if (hasVersionChanged || phoneChanged || !state.hasRenderedLobby) {
            state.hasRenderedLobby = true;
            updateLobbyUI(data);
          }
        }
      } catch (err) {
        console.warn("Poll connection hiccup:", err);
        if (el.connStatusText) el.connStatusText.textContent = "Kobler til på nytt…";
      }

      state.pollTimer = setTimeout(poll, 800);
    }

    poll();
  }

  function stopPolling() {
    state.isPolling = false;
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function updateLobbyUI(room) {
    state.lastRoomData = room;
    if (!lobbyWidget) initLobbyCustomizer();
    if (el.connStatusText) el.connStatusText.textContent = "Live";
    el.playersCountNum.textContent = String(room.playerCount || 1);

    const me = (room.players || []).find((p) => p.id === state.playerId);

    // Calculate colors taken by other players in the room (only 1 player per color)
    const takenColors = {};
    (room.players || []).forEach((p) => {
      if (p.id !== state.playerId && p.color) {
        takenColors[p.color.toLowerCase()] = p.name;
      }
    });

    if (lobbyWidget && typeof lobbyWidget.setDisabledColors === "function") {
      lobbyWidget.setDisabledColors(takenColors);
    }

    // Safety: If the color currently shown in our widget is taken by someone else in the room, switch to our assigned color
    if (me && me.color && lobbyWidget && typeof lobbyWidget.getConfig === "function") {
      const curWidgetCfg = lobbyWidget.getConfig();
      if (curWidgetCfg && curWidgetCfg.headColor && takenColors[curWidgetCfg.headColor.toLowerCase()]) {
        state.avatar = me.avatar || replaceColorInAvatar(state.avatar, me.color);
        if (state.pendingAvatar) {
          state.pendingAvatar = replaceColorInAvatar(state.pendingAvatar, me.color);
        }
        if (typeof lobbyWidget.setConfig === "function") {
          lobbyWidget.setConfig(state.avatar, true);
        }
      }
    }

    // If server resolved/updated our avatar upon room entry
    const hasUnsaved = lobbyWidget && typeof lobbyWidget.hasUnsavedChanges === "function" && lobbyWidget.hasUnsavedChanges();
    const isLocalAvatarPending = isSyncingAvatar || hasUnsaved || Boolean(state.pendingAvatar) || (Date.now() - (state.lastAvatarChangeTime || 0) < 3000);
    if (!isLocalAvatarPending && me && me.avatar && me.avatar !== state.avatar) {
      state.avatar = me.avatar;
      saveSession();
      if (lobbyWidget && typeof lobbyWidget.setConfig === "function") {
        lobbyWidget.setConfig(me.avatar, true);
      }
    }

    // If host status changed, update before rendering tiles so kick buttons match
    if (typeof room.isHost === "boolean" && room.isHost !== state.isHost) {
      state.isHost = room.isHost;
      renderHostVsGuestUI(state.isHost);
      el.hostHint.textContent = state.isHost ? "Du er vert" : `Tilkoblet som ${state.playerName}`;
    }

    // Render players grid only if players list changed
    const effectiveMeAvatar = state.avatar || (me ? me.avatar : "");
    const playersKey = JSON.stringify((room.players || []).map(p => [p.id, p.name, p.color, (p.id === state.playerId ? effectiveMeAvatar : p.avatar), p.isHost, Boolean(p.phoneConnected), Boolean(p.joinedViaPhone)]));
    if (state.lastPlayersKey !== playersKey) {
      state.lastPlayersKey = playersKey;
      el.playersGrid.innerHTML = "";
      (room.players || []).forEach((p) => {
        const isMe = p.id === state.playerId;
        const canKick = state.isHost && !isMe && !p.isHost;
        const hasPhone = Boolean(p.phoneConnected);
        const joinedViaPhone = Boolean(p.joinedViaPhone);
        const playerAvatar = (isMe && state.avatar) ? state.avatar : p.avatar;
        const tile = document.createElement("div");
        tile.className = `player-tile ${p.isHost ? "is-host" : ""} ${isMe ? "is-me" : ""} ${hasPhone ? "has-phone" : ""}`;
        tile.innerHTML = `
          ${p.isHost ? '<span class="player-crown-badge">VERT</span>' : ''}
          ${isMe ? '<span class="player-me-badge">DEG</span>' : ''}
          ${canKick ? `<button type="button" class="player-kick-btn" title="Fjern ${escapeHtml(p.name)} fra rommet" aria-label="Fjern ${escapeHtml(p.name)}">✕</button>` : ''}
          <div class="player-avatar-wrap">${renderAvatarHtml(playerAvatar)}</div>
          <div class="player-name-text">${escapeHtml(p.name)}</div>
          ${joinedViaPhone && !hasPhone ? '<span class="player-joined-phone-tag">Via mobil</span>' : ''}
          ${hasPhone
            ? `<span class="player-phone-badge is-connected" title="${escapeHtml(p.name)} har koblet til mobilkontroller"><span class="phone-live-dot"></span>Mobil</span>`
            : `<button type="button" class="player-pair-btn" title="Koble mobil til ${escapeHtml(p.name)}" aria-label="Koble mobil til ${escapeHtml(p.name)}"><svg viewBox="0 0 24 24" class="player-pair-svg" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="18.2" r="1" fill="currentColor"/></svg></button>`
          }
        `;
        if (canKick) {
          const kickBtn = tile.querySelector(".player-kick-btn");
          if (kickBtn) {
            kickBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              if (confirm(`Vil du fjerne ${p.name} fra party-rommet?`)) {
                kickPlayer(p.id, p.name);
              }
            });
          }
        }
        const pairBtn = tile.querySelector(".player-pair-btn");
        if (pairBtn) {
          pairBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            openPhonePairingModal({ mode: "personal", targetPlayerId: p.id, targetPlayerName: p.name });
          });
        }
        if (hasPhone) {
          const badgeEl = tile.querySelector(".player-phone-badge");
          if (badgeEl) {
            badgeEl.style.cursor = "pointer";
            badgeEl.addEventListener("click", (e) => {
              e.stopPropagation();
              openPhonePairingModal({ mode: "personal", targetPlayerId: p.id, targetPlayerName: p.name });
            });
          }
        }
        el.playersGrid.appendChild(tile);
      });
    }

    if (el.btnToggleReady && me) {
      const meReady = Boolean(me.isReady);
      el.btnToggleReady.classList.toggle("is-ready", meReady);
      el.btnToggleReady.classList.toggle("is-not-ready", !meReady);
      el.btnToggleReady.textContent = meReady ? "✓ Du er klar" : "Meld deg klar";
      el.btnToggleReady.title = meReady ? "Du er klar! Klikk for å sette som ikke klar" : "Du er ikke klar! Klikk for å melde deg klar";
    }

    // Update games list based on current player count & move disabled games to the bottom
    state.lastPlayerCount = room.playerCount || (room.players ? room.players.length : 1);
    try {
      sessionStorage.setItem("party_player_count", String(state.lastPlayerCount));
    } catch (e) {
      // Ignore
    }
    const allReady = (room.players || []).length > 0 && (room.players || []).every((p) => p.isReady);
    const readyCount = (room.players || []).filter((p) => p.isReady).length;
    const totalCount = (room.players || []).length;
    updatePartyGamesListByPlayerCount(state.lastPlayerCount, state.isHost, allReady, readyCount, totalCount);
  }

  function updatePartyGamesListByPlayerCount(playerCount, isHost, allReady = true, readyCount = 1, totalCount = 1) {
    const container = document.getElementById("lobbyGamesList");
    if (!container) return;

    const cards = Array.from(container.querySelectorAll(".lobby-game-card"));
    const enabledCards = [];
    const disabledCards = [];

    cards.forEach((card) => {
      const minPlayers = parseInt(card.dataset.minPlayers || "2", 10);
      const badge = card.querySelector(".lg-card-badge");
      const playMode = card.dataset.playMode || "multi_pc";
      const filter = state.activePlayModeFilter || "all";
      const matchesFilter =
        filter === "all" ||
        (filter === "shared_phone" && (playMode === "shared_phone" || playMode === "both")) ||
        (filter === "both" && playMode === "both") ||
        (filter === "multi_pc" && (playMode === "multi_pc" || playMode === "both"));
      card.classList.toggle("is-filtered-out", !matchesFilter);

      if (badge && !badge.dataset.origText) {
        badge.dataset.origText = badge.textContent.trim();
      }

      const hasEnough = playerCount >= minPlayers;

      if (!hasEnough) {
        if (!card.classList.contains("disabled-playable")) {
          card.classList.add("disabled-playable");
        }
        if (card.classList.contains("active-playable")) {
          card.classList.remove("active-playable");
        }
        if (card.style.order !== "99") card.style.order = "99";
        if (card.dataset.allReady !== "false") card.dataset.allReady = "false";
        const titleMsg = `Trenger minst ${minPlayers} spillere for å starte`;
        if (card.title !== titleMsg) card.title = titleMsg;

        if (badge) {
          const badgeMsg = `Trenger ${minPlayers} spillere`;
          if (badge.textContent !== badgeMsg) badge.textContent = badgeMsg;
          if (badge.className !== "lg-card-badge badge-needed") badge.className = "lg-card-badge badge-needed";
        }
        disabledCards.push(card);
      } else {
        if (card.classList.contains("disabled-playable")) {
          card.classList.remove("disabled-playable");
        }
        if (!card.classList.contains("active-playable")) {
          card.classList.add("active-playable");
        }
        if (card.style.order !== "1") card.style.order = "1";
        const readyVal = allReady ? "true" : "false";
        if (card.dataset.allReady !== readyVal) card.dataset.allReady = readyVal;

        if (badge) {
          const badgeMsg = isHost ? "Start" : (badge.dataset.origText || "Klar");
          if (badge.textContent !== badgeMsg) badge.textContent = badgeMsg;
          if (badge.className !== "lg-card-badge badge-ready") badge.className = "lg-card-badge badge-ready";
          const titleMsg = isHost ? "Trykk for å starte dette spillet for hele rommet" : "Følger verten automatisk";
          if (card.title !== titleMsg) card.title = titleMsg;
        }
        if (card.dataset.allReady !== "true") card.dataset.allReady = "true";
        enabledCards.push(card);
      }
    });

    // Check if DOM ordering actually needs to change!
    const desiredOrder = [...enabledCards, ...disabledCards];
    const currentOrder = Array.from(container.children);
    const orderNeedsChange = desiredOrder.some((card, idx) => currentOrder[idx] !== card);

    if (orderNeedsChange) {
      desiredOrder.forEach((card) => container.appendChild(card));
    }
  }

  async function toggleReady(desiredReady) {
    if (!state.roomCode || !state.playerId) return;
    try {
      const resp = await fetch("/api/party/toggle-ready", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          playerId: state.playerId,
          ready: desiredReady,
        }),
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        state.version = data.state.version;
        updateLobbyUI(data.state);
      }
    } catch (err) {
      console.warn("Toggle ready error:", err);
    }
  }

  async function kickPlayer(targetPlayerId, targetPlayerName) {
    if (!state.isHost || !state.roomCode || !targetPlayerId) return;
    try {
      const resp = await fetch("/api/party/kick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          hostToken: state.hostToken,
          playerId: state.playerId,
          targetPlayerId: targetPlayerId,
        }),
      });
      const data = await resp.json();
      if (data.ok) {
        if (data.state) {
          state.version = data.state.version;
          updateLobbyUI(data.state);
        }
        showToast(`${targetPlayerName || data.kickedName || "Spiller"} ble fjernet fra rommet.`);
      } else if (data.error) {
        showToast(data.error);
      }
    } catch (err) {
      console.warn("Kick player error:", err);
      showToast("Kunne ikke fjerne spilleren.");
    }
  }

  function renderHostVsGuestUI(isHost) {
    el.sectionGameSelector.classList.remove("hidden");
    const sectionHint = document.querySelector("#sectionGameSelector .section-hint");

    if (isHost) {
      el.sectionGameSelector.classList.remove("is-guest-view");
      if (el.playerWaitingBox) el.playerWaitingBox.classList.add("hidden");
      if (sectionHint) sectionHint.textContent = "Trykk på et spill for å starte for hele rommet:";
    } else {
      el.sectionGameSelector.classList.add("is-guest-view");
      if (el.playerWaitingBox) el.playerWaitingBox.classList.remove("hidden");
      if (sectionHint) sectionHint.textContent = "Tilgjengelige partyspill (Verten velger spill):";
    }

    updatePartyGamesListByPlayerCount(state.lastPlayerCount || 1, isHost);
  }

  // Standardized Declarative Game Launcher for Host (Triggered by clicking card)
  let isLaunchingGame = false;

  async function launchPartyGame(cardElement, gameId, getSettings) {
    if (!state.isHost || !state.roomCode || isLaunchingGame) return;
    isLaunchingGame = true;

    const badge = cardElement ? cardElement.querySelector(".lg-card-badge") : null;
    const originalBadgeText = badge ? badge.textContent : "";
    if (badge) {
      badge.textContent = "Starter spill…";
      badge.className = "lg-card-badge badge-ready";
    }
    if (cardElement) {
      cardElement.style.pointerEvents = "none";
      cardElement.style.opacity = "0.75";
    }

    const settings = (typeof getSettings === "function") ? getSettings() : {};

    try {
      const resp = await fetch("/api/party/select-game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          hostToken: state.hostToken,
          gameId: gameId,
          settings: settings,
        }),
      });

      const data = await resp.json();
      if (!data.ok) {
        alert(data.error || "Kunne ikke starte spillet.");
        if (badge) badge.textContent = originalBadgeText;
        if (cardElement) {
          cardElement.style.pointerEvents = "";
          cardElement.style.opacity = "";
        }
        isLaunchingGame = false;
        return;
      }

      const target = data.gameUrl || `/${gameId.replace(/_/g, "-")}/?room=${encodeURIComponent(state.roomCode)}&player=${encodeURIComponent(state.playerId)}`;
      window.location.href = target;
    } catch (err) {
      console.error("Launch error:", err);
      alert("Nettverksfeil ved start av spill.");
      if (badge) badge.textContent = originalBadgeText;
      if (cardElement) {
        cardElement.style.pointerEvents = "";
        cardElement.style.opacity = "";
      }
      isLaunchingGame = false;
    }
  }

  const GAME_LAUNCHERS = [
    { cardId: "gameCardBowling", id: "bowling", settings: () => ({}) },
    { cardId: "gameCardTennis", id: "tennis", settings: () => ({}) },
    { cardId: "gameCardOrdbombe", id: "ordbombe", settings: () => ({}) },
    { cardId: "gameCardTegnOgGjett", id: "tegn_og_gjett", settings: () => ({}) },
    { cardId: "gameCardSjakk", id: "sjakk", settings: () => ({}) },
    { cardId: "gameCardKorridorer", id: "korridorer", settings: () => ({}) },
    { cardId: "gameCardTurbosladd", id: "turbosladd", settings: () => ({}) },
    { cardId: "gameCardKuleregn", id: "kuleregn", settings: () => ({}) },
    { cardId: "gameCardF1", id: "f1", settings: () => ({}) },
    { cardId: "gameCardVerdenskart", id: "verdenskart", settings: () => ({}) },
  ];

  GAME_LAUNCHERS.forEach(({ cardId, id, settings }) => {
    const card = document.getElementById(cardId);
    if (!card) return;

    card.addEventListener("click", () => {
      if (!state.isHost) {
        showToast("Bare romverten kan starte et spill.");
        return;
      }

      if (card.classList.contains("disabled-playable")) {
        const minPlayers = card.dataset.minPlayers || "2";
        showToast(`Dette spillet krever minst ${minPlayers} spillere.`);
        return;
      }

      launchPartyGame(card, id, settings);
    });
  });

  // Copy invitation link
  if (el.btnCopyLink) {
    el.btnCopyLink.addEventListener("click", async () => {
      const joinUrl = `${window.location.origin}/party/?code=${encodeURIComponent(state.roomCode)}`;
      try {
        await navigator.clipboard.writeText(joinUrl);
        const originalText = el.btnCopyLink.textContent;
        el.btnCopyLink.textContent = "✓ Kopiert!";
        setTimeout(() => el.btnCopyLink.textContent = originalText, 2000);
      } catch (e) {
        prompt("Kopier denne lenken:", joinUrl);
      }
    });
  }

  if (el.roomCodeDisplay) {
    el.roomCodeDisplay.addEventListener("click", async () => {
      if (!state.roomCode) return;
      try {
        await navigator.clipboard.writeText(state.roomCode);
        showToast(`Romkode «${state.roomCode}» kopiert!`);
      } catch (_) {
        showToast(`Romkode: ${state.roomCode}`);
      }
    });
  }

  // Leave room
  async function leaveRoom() {
    stopPolling();
    if (state.roomCode && state.playerId) {
      try {
        await fetch("/api/party/leave", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode: state.roomCode,
            playerId: state.playerId,
          }),
        });
      } catch (e) { }
    }

    if (lobbyWidget) {
      lobbyWidget.destroy();
      lobbyWidget = null;
    }

    document.body.classList.remove("party-in-lobby");
    try {
      sessionStorage.removeItem("party_room_code");
      sessionStorage.removeItem("party_player_id");
      sessionStorage.removeItem("party_host_token");
      sessionStorage.removeItem("party_player_name");
      sessionStorage.removeItem("party_preferred_game");
      sessionStorage.removeItem("party_just_left");
      localStorage.removeItem("party_room_code");
      localStorage.removeItem("party_player_id");
      localStorage.removeItem("party_host_token");
      localStorage.removeItem("party_preferred_game");
      localStorage.removeItem("party_just_left");
    } catch (_) {}
    state.roomCode = null;
    state.hostToken = null;
    state.playerId = null;
    state.isHost = false;
    state.hasRenderedLobby = false;
    state.lastPlayersKey = null;
    state.version = -1;

    history.replaceState(null, "", "/party/");
    enterEntryView();
  }

  el.headerBackLink?.addEventListener("click", (e) => {
    if (state.roomCode) {
      e.preventDefault();
      if (confirm("Er du sikker på at du vil forlate party-rommet?")) {
        leaveRoom();
      }
    }
  });

  if (el.btnLeaveRoom) {
    el.btnLeaveRoom.addEventListener("click", () => {
      if (confirm("Er du sikker på at du vil forlate party-rommet?")) {
        leaveRoom();
      }
    });
  }

  if (el.btnToggleReady) {
    el.btnToggleReady.addEventListener("click", () => {
      const me = (state.lastRoomData && state.lastRoomData.players)
        ? state.lastRoomData.players.find(p => p.id === state.playerId)
        : null;
      const currentReady = me ? Boolean(me.isReady) : false;
      toggleReady(!currentReady);
    });
  }

  // Cheer / reaction button animations
  document.querySelectorAll(".cheer-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      btn.style.transform = "scale(1.4)";
      setTimeout(() => btn.style.transform = "", 200);
    });
  });

  function escapeHtml(str) {
    return String(str || "").replace(/[&<>"']/g, m => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    })[m]);
  }

  // Initialization: check query params (?code=ABCD or ?room=ABCD, player, hostToken)
  const urlParams = new URLSearchParams(window.location.search);
  const codeParam = (urlParams.get("code") || urlParams.get("room") || "").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  const playerParam = (urlParams.get("player") || urlParams.get("playerId") || "").trim();
  const hostTokenParam = (urlParams.get("token") || urlParams.get("hostToken") || "").trim();

  if (codeParam && codeParam.length === 4 && playerParam) {
    sessionStorage.setItem("party_room_code", codeParam);
    sessionStorage.setItem("party_player_id", playerParam);
    localStorage.setItem("party_room_code", codeParam);
    localStorage.setItem("party_player_id", playerParam);
    if (hostTokenParam) {
      sessionStorage.setItem("party_host_token", hostTokenParam);
      localStorage.setItem("party_host_token", hostTokenParam);
    }
  }

  // Set random character creator figure for Party Lounge header
  const partyHeaderIcon = document.getElementById("partyHeaderIcon");
  if (partyHeaderIcon && window.CharacterCreator) {
    const randomCfg = window.CharacterCreator.getRandomConfig();
    window.CharacterCreator.getDataUrl(randomCfg).then(url => {
      partyHeaderIcon.src = url;
    }).catch(() => {
      partyHeaderIcon.src = window.CharacterCreator.getAvatarImgSrc();
    });
  }

  // Listen for character asset preloading and external updates to refresh player tiles
  window.addEventListener("character-creator-ready", () => {
    state.lastPlayersKey = null;
    if (state.lastRoomData) {
      updateLobbyUI(state.lastRoomData);
    }
  });

  window.addEventListener("spillhjornet:characterUpdated", (e) => {
    if (e && e.detail && lobbyWidget && e.detail.sourceId === lobbyWidget.widgetId) {
      return;
    }
    state.lastPlayersKey = null;
    if (state.lastRoomData) {
      updateLobbyUI(state.lastRoomData);
    }
  });

  if (loadSession()) {
    enterLobbyView();
  } else if (codeParam && codeParam.length === 4) {
    // Shared link /party/?code=ABCD: auto-join using saved or default profile
    const name = localStorage.getItem("spillhjornet_player_name") || "Spiller";
    const av = localStorage.getItem("party_avatar") || getInitialAvatar();
    fetch("/api/party/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomCode: codeParam, playerName: name, avatar: av }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data.ok) {
          state.roomCode = data.roomCode;
          state.playerId = data.playerId;
          state.playerName = data.playerName;
          state.avatar = data.avatar || av;
          state.isHost = false;
          saveSession();
          enterLobbyView();
        } else {
          showToast(data.error || "Fant ikke party-rommet.");
          enterEntryView(codeParam);
        }
      })
      .catch(() => {
        showToast("Kunne ikke koble til party-rommet.");
        enterEntryView(codeParam);
      });
  } else {
    // No active room: show Create / Join Party entry view
    enterEntryView();
  }

  const PLAY_MODE_HINTS = {
    all: "Alle partyspill — velg etter om dere deler én skjerm med telefoner eller sitter på hver sin PC.",
    shared_phone: "Én felles skjerm + hver spiller styrer med telefonen (viser også hybridspill).",
    both: "Kan spilles både på delt skjerm med mobilkontroller og på flere PC-er.",
    multi_pc: "Alle spiller fra hver sin PC/nettleser (viser også hybridspill).",
  };

  function applyPlayModeFilter(mode) {
    const next = PLAY_MODE_HINTS[mode] ? mode : "all";
    state.activePlayModeFilter = next;
    if (el.gameModeFilterBar) {
      el.gameModeFilterBar.querySelectorAll(".mode-filter-btn").forEach((btn) => {
        const active = btn.dataset.mode === next;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", active ? "true" : "false");
      });
    }
    if (el.playModeHint) el.playModeHint.textContent = PLAY_MODE_HINTS[next];
    updatePartyGamesListByPlayerCount(state.lastPlayerCount || 1, state.isHost);
  }

  if (el.gameModeFilterBar) {
    el.gameModeFilterBar.querySelectorAll(".mode-filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => applyPlayModeFilter(btn.dataset.mode || "all"));
    });
  }

  let lastPhoneUiSig = null;

  function updatePhoneStatusUi(connected, connectedPhones = []) {
    const phones = Array.isArray(connectedPhones) ? connectedPhones : [];
    const uiSig = JSON.stringify([connected, phones.map((c) => [c.playerId, c.name, c.color]), state.phoneModalMode, state.phoneModalTargetPlayerId]);
    if (lastPhoneUiSig === uiSig) return;
    lastPhoneUiSig = uiSig;

    const count = phones.length;
    if (el.phoneCtrlStatus) {
      el.phoneCtrlStatus.textContent = count > 0 ? `${count} tilkoblet` : "0 tilkoblet";
      el.phoneCtrlStatus.classList.toggle("is-on", count > 0);
    }

    if (el.connectedPhonesBar) {
      if (count === 0) {
        el.connectedPhonesBar.innerHTML = '<span class="connected-phones-empty">Ingen telefoner tilkoblet ennå — skann Rom-QR for å koble til</span>';
      } else {
        el.connectedPhonesBar.innerHTML = phones.map((cp) => `
          <button type="button" class="connected-phone-chip" data-pid="${escapeHtml(cp.playerId)}" title="Vis mobilstatus for ${escapeHtml(cp.name)}">
            <span class="phone-live-dot" style="background:${escapeHtml(cp.color || "#10b981")};"></span>
            <span>${escapeHtml(cp.name)}</span>
          </button>
        `).join("");
        el.connectedPhonesBar.querySelectorAll("[data-pid]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const target = phones.find((x) => x.playerId === btn.dataset.pid);
            openPhonePairingModal({
              mode: "personal",
              targetPlayerId: btn.dataset.pid,
              targetPlayerName: target ? target.name : "Spiller",
            });
          });
        });
      }
    }

    if (el.btnOpenPhonePair) {
      el.btnOpenPhonePair.textContent = connected ? "Min mobil (På)" : "Min mobil";
    }

    if (state.phoneModalMode === "room") {
      if (el.phoneModalStatus) {
        el.phoneModalStatus.textContent = count === 1 ? "1 mobil tilkoblet" : `${count} mobiler tilkoblet`;
        el.phoneModalStatus.style.color = count > 0 ? "#34d399" : "#fbbf24";
      }
      if (el.phoneDisconnectWrap) el.phoneDisconnectWrap.classList.add("hidden");
    } else {
      const targetId = state.phoneModalTargetPlayerId || state.playerId;
      const targetConnected = targetId === state.playerId
        ? connected
        : phones.some((c) => c.playerId === targetId);
      if (el.phoneModalStatus) {
        el.phoneModalStatus.textContent = targetConnected ? "Tilkoblet!" : "Venter på telefon…";
        el.phoneModalStatus.style.color = targetConnected ? "#34d399" : "#fbbf24";
      }
      if (el.phoneDisconnectWrap) {
        el.phoneDisconnectWrap.classList.toggle("hidden", !targetConnected);
      }
    }
  }

  function getPhoneBaseOrigin(lanIp) {
    const loc = window.location;
    const isLocalHost = loc.hostname === "localhost" || loc.hostname === "127.0.0.1" || loc.hostname === "0.0.0.0";
    const host = (isLocalHost && lanIp) ? lanIp : loc.hostname;
    const portPart = loc.port ? `:${loc.port}` : "";
    return `${loc.protocol}//${host}${portPart}`;
  }

  function buildPhonePairUrl(pairCode, lanIp) {
    return `${getPhoneBaseOrigin(lanIp)}/f1/controller.html?pair=${encodeURIComponent(pairCode)}`;
  }

  function buildRoomPhoneUrl(roomCode, lanIp) {
    return `${getPhoneBaseOrigin(lanIp)}/f1/controller.html?room=${encodeURIComponent(roomCode)}`;
  }

  function syncPhoneModalTabs(mode) {
    const isRoom = mode === "room";
    el.tabModalRoomQr?.classList.toggle("is-active", isRoom);
    el.tabModalRoomQr?.setAttribute("aria-selected", isRoom ? "true" : "false");
    el.tabModalPersonalPair?.classList.toggle("is-active", !isRoom);
    el.tabModalPersonalPair?.setAttribute("aria-selected", !isRoom ? "true" : "false");
  }

  function openRoomPhoneQrModal() {
    if (!state.roomCode || !el.modalPhonePair) return;
    state.phoneModalMode = "room";
    state.phoneModalTargetPlayerId = null;
    state.phoneModalTargetPlayerName = null;
    syncPhoneModalTabs("room");
    el.modalPhonePair.classList.remove("hidden");

    const lanIp = state.lastRoomData ? state.lastRoomData.lanIp : null;
    const url = buildRoomPhoneUrl(state.roomCode, lanIp);
    const titleSpan = el.phoneModalTitle ? el.phoneModalTitle.querySelector("span") : null;
    if (titleSpan) titleSpan.textContent = "Rom-QR for mobiler";
    if (el.phoneModalDesc) {
      el.phoneModalDesc.innerHTML = "Alle kan skanne denne QR-koden med mobilen (samme Wi-Fi) for å <strong>bli med i rommet og lage sin figur</strong> — eller koble til en eksisterende spiller. Fungerer i <strong>Bowling</strong>, <strong>Tennis</strong>, <strong>F1</strong>, <strong>Turbosladd</strong> og <strong>Stridsvogn</strong>.";
    }
    if (el.phonePairCodeLabel) el.phonePairCodeLabel.textContent = "ROMKODE";
    if (el.phonePairCode) el.phonePairCode.textContent = state.roomCode;
    if (el.phonePairStatusLabel) el.phonePairStatusLabel.textContent = "TILKOBLET";
    if (el.phonePairUrl) el.phonePairUrl.value = url;
    if (el.phoneQrWrap && window.NTNUGamesQR) {
      el.phoneQrWrap.innerHTML = window.NTNUGamesQR.renderSvg(url, 192);
    }
    lastPhoneUiSig = null;
    const phones = (state.lastRoomData && Array.isArray(state.lastRoomData.connectedPhones)) ? state.lastRoomData.connectedPhones : [];
    updatePhoneStatusUi(Boolean(state.lastRoomData && state.lastRoomData.phoneControllerConnected), phones);
  }

  async function openPhonePairingModal(opts = {}) {
    if (opts.mode === "room") {
      openRoomPhoneQrModal();
      return;
    }
    const targetPlayerId = opts.targetPlayerId || state.playerId;
    const targetPlayerName = opts.targetPlayerName || state.playerName || "Spiller";
    if (!state.roomCode || !targetPlayerId || !el.modalPhonePair) return;

    state.phoneModalMode = "personal";
    state.phoneModalTargetPlayerId = targetPlayerId;
    state.phoneModalTargetPlayerName = targetPlayerName;
    syncPhoneModalTabs("personal");
    el.modalPhonePair.classList.remove("hidden");

    const titleSpan = el.phoneModalTitle ? el.phoneModalTitle.querySelector("span") : null;
    if (titleSpan) titleSpan.textContent = `Koble mobil til ${targetPlayerName}`;
    if (el.phoneModalDesc) {
      el.phoneModalDesc.innerHTML = `Skann QR-koden for å koble en telefon direkte til <strong>${escapeHtml(targetPlayerName)}</strong>. Kontrolleren følger spilleren i <strong>Bowling</strong>, <strong>Tennis</strong>, <strong>F1</strong>, <strong>Turbosladd</strong> og <strong>Stridsvogn</strong> — og du kan også tilpasse figuren fra mobilen.`;
    }
    if (el.phonePairCodeLabel) el.phonePairCodeLabel.textContent = "PARINGSKODE";
    if (el.phonePairStatusLabel) el.phonePairStatusLabel.textContent = "STATUS";
    if (el.phoneQrWrap) el.phoneQrWrap.textContent = "Laster QR-kode…";

    try {
      const resp = await fetch("/api/f1/controller/create-pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          playerId: targetPlayerId,
          playerName: targetPlayerName,
        }),
      });
      const data = await resp.json();
      if (!data.ok) {
        if (el.phoneQrWrap) el.phoneQrWrap.textContent = data.error || "Kunne ikke opprette kode.";
        return;
      }
      const url = buildPhonePairUrl(data.pairCode, data.lanIp);
      if (el.phonePairCode) el.phonePairCode.textContent = data.pairCode;
      if (el.phonePairUrl) el.phonePairUrl.value = url;
      if (el.phoneQrWrap && window.NTNUGamesQR) {
        el.phoneQrWrap.innerHTML = window.NTNUGamesQR.renderSvg(url, 188);
      }
      lastPhoneUiSig = null;
      const phones = (state.lastRoomData && Array.isArray(state.lastRoomData.connectedPhones)) ? state.lastRoomData.connectedPhones : [];
      const meConn = targetPlayerId === state.playerId
        ? Boolean(data.connected)
        : Boolean(state.lastRoomData && state.lastRoomData.phoneControllerConnected);
      updatePhoneStatusUi(meConn, phones);
    } catch (_) {
      if (el.phoneQrWrap) el.phoneQrWrap.textContent = "Feil ved opprettelse av paringskode.";
    }
  }

  if (el.btnOpenRoomPhoneQr) {
    el.btnOpenRoomPhoneQr.addEventListener("click", openRoomPhoneQrModal);
  }
  if (el.btnOpenPhonePair) {
    el.btnOpenPhonePair.addEventListener("click", () => openPhonePairingModal({ mode: "personal" }));
  }
  if (el.tabModalRoomQr) {
    el.tabModalRoomQr.addEventListener("click", openRoomPhoneQrModal);
  }
  if (el.tabModalPersonalPair) {
    el.tabModalPersonalPair.addEventListener("click", () => {
      openPhonePairingModal({
        mode: "personal",
        targetPlayerId: state.phoneModalTargetPlayerId || state.playerId,
        targetPlayerName: state.phoneModalTargetPlayerName || state.playerName || "Spiller",
      });
    });
  }
  if (el.btnClosePhoneModal) {
    el.btnClosePhoneModal.addEventListener("click", () => el.modalPhonePair?.classList.add("hidden"));
  }
  if (el.modalPhonePair) {
    el.modalPhonePair.addEventListener("click", (e) => {
      if (e.target === el.modalPhonePair) el.modalPhonePair.classList.add("hidden");
    });
  }
  if (el.btnCopyPhoneUrl) {
    el.btnCopyPhoneUrl.addEventListener("click", () => {
      if (el.phonePairUrl?.value) {
        navigator.clipboard?.writeText(el.phonePairUrl.value).catch(() => {});
        showToast("Kontrollerlenke kopiert!");
      }
    });
  }
  if (el.btnDisconnectPhone) {
    el.btnDisconnectPhone.addEventListener("click", async () => {
      const targetId = state.phoneModalTargetPlayerId || state.playerId;
      await fetch("/api/f1/controller/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, playerId: targetId }),
      }).catch(() => {});
      const remaining = (state.lastRoomData && Array.isArray(state.lastRoomData.connectedPhones))
        ? state.lastRoomData.connectedPhones.filter((c) => c.playerId !== targetId)
        : [];
      lastPhoneUiSig = null;
      updatePhoneStatusUi(targetId === state.playerId ? false : Boolean(state.lastRoomData?.phoneControllerConnected), remaining);
      showToast("Mobilkontroller frakoblet.");
    });
  }

  updateHeaderBackButton();

})();
