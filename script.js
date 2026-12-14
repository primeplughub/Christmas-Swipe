
const METERED_API_KEY = "04f821be49252b84a158527e8863b16c004b";
const METERED_DOMAIN = "christmas-swipe.metered.live";

const $ = id => document.getElementById(id);

const choosePhoto = $("choosePhoto");
const photoInput = $("photoInput");
const emptyPhoto = $("emptyPhoto");
const selectedPhoto = $("selectedPhoto");
const photoPreview = $("photoPreview");
const fileName = $("fileName");
const removePhoto = $("removePhoto");
const myDeviceId = $("myDeviceId");
const remoteDeviceId = $("remoteDeviceId");
const connectButton = $("connectButton");
const connectionMessage = $("connectionMessage");
const deviceStatus = $("deviceStatus");

let peer;
let connection;
let selectedFile = null;
let photoUrl = null;

let receivedInfo = null;
let receivedChunks = [];
let receivedBytes = 0;
let receiveQueue = Promise.resolve();

// CONNECTION ANIMATION
const css = document.createElement("style");
css.textContent = `
.connection-visual {
  display:flex; justify-content:center; align-items:center;
  gap:14px; padding:12px; margin:10px auto;
}
.connection-orb {
  width:38px;height:38px;border-radius:50%;
  border:2px solid #d9b66b;display:grid;
  place-items:center;position:relative;
}
.connection-orb::before {
  content:"";position:absolute;inset:-7px;
  border:1px solid #d9b66b66;border-radius:50%;
  animation:orbitPulse 1.5s infinite;
}
.connection-orb.connecting {
  border-top-color:transparent;
  animation:spin 1s linear infinite;
}
.connection-orb.connected {
  background:#1b7548;border-color:#7de5a5;
  color:white;animation:successPop .4s ease;
}
.connection-particles {display:flex;gap:5px}
.connection-particles i {
  width:6px;height:6px;border-radius:50%;
  background:#e8c77d;animation:particle 1s infinite alternate;
}
.connection-particles i:nth-child(2){animation-delay:.2s}
.connection-particles i:nth-child(3){animation-delay:.4s}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes orbitPulse{50%{transform:scale(1.18);opacity:.25}}
@keyframes particle{to{transform:translateY(-7px);opacity:.3}}
@keyframes successPop{50%{transform:scale(1.25)}}
`;
document.head.appendChild(css);

const pairingPanel = document.querySelector(".pairing-panel");
const visual = document.createElement("div");

visual.className = "connection-visual";
visual.innerHTML = `
  <div class="connection-orb"><span>✦</span></div>
  <div class="connection-particles"><i></i><i></i><i></i></div>
`;

if (pairingPanel) pairingPanel.appendChild(visual);

function animate(state) {
  const orb = visual.querySelector(".connection-orb");
  const particles = visual.querySelector(".connection-particles");

  orb.className = "connection-orb";

  if (state === "connecting") {
    orb.classList.add("connecting");
    orb.innerHTML = "<span>✦</span>";
    particles.style.display = "flex";
  } else if (state === "connected") {
    orb.classList.add("connected");
    orb.innerHTML = "<span>✓</span>";
    particles.style.display = "none";
  } else {
    orb.innerHTML = "<span>✦</span>";
    particles.style.display = "none";
  }
}

function message(text) {
  connectionMessage.textContent = text;
}

function generateCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// TURN CONFIGURATION
async function getIceServers() {
  const url =
    `https://${METERED_DOMAIN}/api/v1/turn/credentials?apiKey=${encodeURIComponent(METERED_API_KEY)}`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("TURN credentials unavailable: " + response.status);
  }

  const servers = await response.json();

  if (!Array.isArray(servers) || !servers.length) {
    throw new Error("Invalid TURN server response");
  }

  return servers;
}

// START PEER
async function startPeer() {
  try {
    message("Preparing connection...");
    animate("connecting");

    const iceServers = await getIceServers();

    peer = new Peer(generateCode(), {
      config: {
        iceServers,
        iceTransportPolicy: "all"
      }
    });

    peer.on("open", id => {
      myDeviceId.textContent = id;
      message("Your device is ready.");
      animate("idle");
    });

    peer.on("connection", conn => {
      setupConnection(conn);
      message("Incoming connection...");
      animate("connecting");
    });

    peer.on("error", error => {
      console.error("Peer error:", error);
      message("Connection service error. Refresh and retry.");
      animate("idle");
    });

    peer.on("disconnected", () => {
      message("Reconnecting...");
      peer.reconnect();
    });

  } catch (error) {
    console.error(error);
    message("TURN setup failed. Check your API key.");
    animate("idle");
  }
}

// CONNECT
connectButton.addEventListener("click", () => {
  const code = remoteDeviceId.value.trim();

  if (!/^\d{6}$/.test(code)) {
    message("Enter a valid 6-digit code.");
    return;
  }

  if (code === myDeviceId.textContent) {
    message("You cannot connect to yourself.");
    return;
  }

  if (!peer || !peer.open) {
    message("Your device is not ready.");
    return;
  }

  connectButton.disabled = true;
  message("Connecting to device...");
  animate("connecting");

  const conn = peer.connect(code, {
    reliable: true,
    serialization: "binary"
  });

  setupConnection(conn);
});

// CONNECTION EVENTS
function setupConnection(conn) {
  connection = conn;

  conn.on("open", () => {
    message("Connected! Swipe a photo upward.");
    animate("connected");
    connectButton.disabled = false;

    if (deviceStatus) {
      const status = deviceStatus.querySelector("span:last-of-type");
      if (status) status.textContent = "Device connected";
    }
  });

  conn.on("data", data => {
    receiveQueue = receiveQueue
      .then(() => handleIncomingData(data))
      .catch(error => {
        console.error("Receive error:", error);
        message("Photo receiving failed.");
      });
  });

  conn.on("close", () => {
    message("Device disconnected.");
    animate("idle");
    connection = null;
    connectButton.disabled = false;
  });

  conn.on("error", error => {
    console.error(error);
    message("Connection failed. Try again.");
    animate("idle");
    connectButton.disabled = false;
  });
}

// PHOTO SELECTION
choosePhoto.addEventListener("click", () => {
  photoInput.click();
});

photoInput.addEventListener("change", () => {
  const file = photoInput.files[0];

  if (!file) return;

  if (!file.type.startsWith("image/")) {
    message("Select an image file.");
    return;
  }

  selectedFile = file;
  showPhoto(file);
  message("Photo ready. Swipe upward to send.");
});

// DISPLAY PHOTO
function showPhoto(file) {
  if (photoUrl) URL.revokeObjectURL(photoUrl);

  photoUrl = URL.createObjectURL(file);

  photoPreview.onload = () => {
    message("Photo loaded successfully.");
  };

  photoPreview.onerror = () => {
    message("Image could not be displayed. Try another photo.");
  };

  photoPreview.src = photoUrl;
  fileName.textContent = file.name;

  emptyPhoto.style.display = "none";
  selectedPhoto.style.display = "block";
}

// REMOVE PHOTO
removePhoto.addEventListener("click", event => {
  event.stopPropagation();

  selectedFile = null;
  photoInput.value = "";

  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = null;

  photoPreview.removeAttribute("src");
  selectedPhoto.style.display = "none";
  emptyPhoto.style.display = "flex";

  message("Choose another photo.");
});

// SWIPE DETECTION
let startY = 0;

selectedPhoto.addEventListener("pointerdown", event => {
  if (event.target.closest("button")) return;
  startY = event.clientY;
});

selectedPhoto.addEventListener("pointerup", event => {
  if (event.target.closest("button")) return;

  if (startY - event.clientY > 70) {
    sendPhoto();
  }
});

// SEND PHOTO
async function sendPhoto() {
  if (!selectedFile) {
    message("Choose a photo first.");
    return;
  }

  const conn = connection;

  if (!conn || !conn.open) {
    message("Connect to another device first.");
    return;
  }

  const file = selectedFile;

  try {
    message("Preparing photo...");

    const buffer = await file.arrayBuffer();
    const chunkSize = 16 * 1024;

    conn.send({
      type: "photo-start",
      name: file.name,
      mime: file.type,
      size: buffer.byteLength
    });

    for (let i = 0; i < buffer.byteLength; i += chunkSize) {
      if (!conn.open) throw new Error("Connection lost");

      while (
        conn.dataChannel &&
        conn.dataChannel.bufferedAmount > 256 * 1024
      ) {
        await new Promise(resolve => setTimeout(resolve, 20));
      }

      const chunk = buffer.slice(i, i + chunkSize);
      conn.send(chunk);

      const percent = Math.min(
        100,
        Math.round((i + chunk.byteLength) / buffer.byteLength * 100)
      );

      message("Sending photo... " + percent + "%");
    }

    conn.send({ type: "photo-end" });
    message("Photo sent. Waiting for confirmation...");

  } catch (error) {
    console.error(error);
    message("Photo transfer failed.");
  }
}

// RECEIVE PHOTO
async function handleIncomingData(data) {
  if (data && data.type === "photo-start") {
    receivedInfo = data;
    receivedChunks = [];
    receivedBytes = 0;

    message("Receiving photo...");
    return;
  }

  if (data instanceof ArrayBuffer) {
    if (!receivedInfo) return;

    receivedChunks.push(data);
    receivedBytes += data.byteLength;

    const percent = Math.min(
      100,
      Math.round(receivedBytes / receivedInfo.size * 100)
    );

    message("Receiving photo... " + percent + "%");
    return;
  }

  if (ArrayBuffer.isView(data)) {
    if (!receivedInfo) return;

    const chunk = data.buffer.slice(
      data.byteOffset,
      data.byteOffset + data.byteLength
    );

    receivedChunks.push(chunk);
    receivedBytes += chunk.byteLength;
    return;
  }

  if (data && data.type === "photo-end") {
    if (!receivedInfo) return;

    const info = receivedInfo;

    if (receivedBytes !== info.size) {
      message("Photo incomplete. Please resend.");
      resetReceiver();
      return;
    }

    const blob = new Blob(receivedChunks, {
      type: info.mime || "image/jpeg"
    });

    if (!blob.size || blob.size !== info.size) {
      message("Photo data is damaged. Please resend.");
      resetReceiver();
      return;
    }

    const file = new File(
      [blob],
      info.name || "Received-photo.jpg",
      { type: info.mime || "image/jpeg" }
    );

    resetReceiver();

    selectedFile = file;
    showPhoto(file);

    connection.send({ type: "transfer-complete" });
    message("Photo received. Loading image...");

    return;
  }

  if (data && data.type === "transfer-complete") {
    message("Photo delivered successfully!");
  }
}

function resetReceiver() {
  receivedInfo = null;
  receivedChunks = [];
  receivedBytes = 0;
}

// START
startPeer();
