
const METERED_API_KEY = "04f821be49252b84a158527e8863b16c004b";
const METERED_DOMAIN = "christmas-swipe.metered.live";

// ELEMENTS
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
let receivedChunks = [];
let receivedInfo = null;
let photoUrl = null;

// ANIMATION STYLES
const animationCSS = document.createElement("style");
animationCSS.textContent = `
.connection-visual {
  display:flex; justify-content:center; align-items:center;
  gap:14px; padding:12px; margin:10px auto;
}
.connection-orb {
  width:38px; height:38px; border-radius:50%;
  border:2px solid #d9b66b; position:relative;
  display:grid; place-items:center;
}
.connection-orb::before {
  content:""; position:absolute; inset:-7px;
  border:1px solid #d9b66b66; border-radius:50%;
  animation:orbitPulse 1.5s infinite;
}
.connection-orb.connecting {
  border-top-color:transparent;
  animation:spin 1s linear infinite;
}
.connection-orb.connected {
  background:#1b7548; border-color:#7de5a5;
  color:white; animation:successPop .4s ease;
}
.connection-orb span { font-size:17px; }
.connection-particles { display:flex; gap:5px; }
.connection-particles i {
  width:6px; height:6px; border-radius:50%;
  background:#e8c77d; animation:particle 1s infinite alternate;
}
.connection-particles i:nth-child(2) { animation-delay:.2s; }
.connection-particles i:nth-child(3) { animation-delay:.4s; }
@keyframes spin { to { transform:rotate(360deg); } }
@keyframes orbitPulse {
  50% { transform:scale(1.18); opacity:.25; }
}
@keyframes particle {
  to { transform:translateY(-7px); opacity:.3; }
}
@keyframes successPop {
  50% { transform:scale(1.25); }
}
`;
document.head.appendChild(animationCSS);

// ADD ANIMATION TO PAIRING PANEL
const pairingPanel = document.querySelector(".pairing-panel");
const visual = document.createElement("div");
visual.className = "connection-visual";
visual.innerHTML = `
  <div class="connection-orb"><span>✦</span></div>
  <div class="connection-particles">
    <i></i><i></i><i></i>
  </div>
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

// GET METERED TURN SERVERS
async function getIceServers() {
  const url =
    `https://${METERED_DOMAIN}/api/v1/turn/credentials?apiKey=${encodeURIComponent(METERED_API_KEY)}`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Could not load TURN servers");
  }

  const servers = await response.json();

  if (!Array.isArray(servers) || !servers.length) {
    throw new Error("Invalid TURN configuration");
  }

  return servers;
}

// START DEVICE
async function startPeer() {
  try {
    message("Preparing secure connection...");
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
      message("Incoming device connection...");
      animate("connecting");
    });

    peer.on("error", err => {
      console.error("Peer error:", err);

      if (err.type === "unavailable-id") {
        startPeer();
      } else {
        message("Connection error. Please refresh and retry.");
        animate("idle");
      }
    });

    peer.on("disconnected", () => {
      message("Reconnecting to connection service...");
      peer.reconnect();
    });

  } catch (error) {
    console.error(error);
    message("TURN setup failed. Check your API key and internet.");
    animate("idle");
  }
}

// CONNECT TO ANOTHER DEVICE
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

  message("Connecting to nearby device...");
  animate("connecting");
  connectButton.disabled = true;

  const conn = peer.connect(code, { reliable: true });
  setupConnection(conn);
});

// HANDLE CONNECTION
function setupConnection(conn) {
  connection = conn;

  conn.on("open", () => {
    message("Connected! Swipe a photo upward to send.");
    animate("connected");
    connectButton.disabled = false;

    if (deviceStatus) {
      const status = deviceStatus.querySelector("span:last-of-type");
      if (status) status.textContent = "Device connected";
    }
  });

  conn.on("data", handleIncomingData);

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

// SELECT PHOTO
choosePhoto.addEventListener("click", () => photoInput.click());

photoInput.addEventListener("change", () => {
  const file = photoInput.files[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    message("Please select an image.");
    return;
  }

  selectedFile = file;
  showPhoto(file);
  message("Photo ready. Swipe upward to send.");
});

function showPhoto(file) {
  if (photoUrl) URL.revokeObjectURL(photoUrl);

  photoUrl = URL.createObjectURL(file);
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

// UPWARD SWIPE
let startY = 0;

selectedPhoto.addEventListener("pointerdown", event => {
  if (event.target.closest("button")) return;
  startY = event.clientY;
});

selectedPhoto.addEventListener("pointerup", event => {
  if (event.target.closest("button")) return;

  if (startY - event.clientY > 70) sendPhoto();
});

// SEND PHOTO
async function sendPhoto() {
  if (!selectedFile) {
    message("Choose a photo first.");
    return;
  }

  if (!connection || !connection.open) {
    message("Connect to another device first.");
    return;
  }

  const conn = connection;
  const file = selectedFile;

  try {
    message("Sending your photo...");

    conn.send({
      type: "photo-start",
      name: file.name,
      mime: file.type
    });

    const buffer = await file.arrayBuffer();
    const chunkSize = 16 * 1024;

    for (let i = 0; i < buffer.byteLength; i += chunkSize) {
      if (!conn.open) throw new Error("Connection lost");

      while (
        conn.dataChannel &&
        conn.dataChannel.bufferedAmount > 256 * 1024
      ) {
        await new Promise(resolve => setTimeout(resolve, 20));
      }

      conn.send(buffer.slice(i, i + chunkSize));
    }

    conn.send({ type: "photo-end" });
    message("Photo sent. Waiting for confirmation...");

  } catch (error) {
    console.error(error);
    message("Transfer failed. Please retry.");
  }
}

// RECEIVE PHOTO
function handleIncomingData(data) {
  if (data && data.type === "photo-start") {
    receivedInfo = data;
    receivedChunks = [];
    message("Receiving photo...");
    return;
  }

  if (data instanceof ArrayBuffer) {
    receivedChunks.push(data);
    return;
  }

  if (data && data.type === "photo-end") {
    if (!receivedInfo) return;

    const blob = new Blob(receivedChunks, {
      type: receivedInfo.mime || "image/jpeg"
    });

    const file = new File(
      [blob],
      receivedInfo.name || "Received-photo.jpg",
      { type: receivedInfo.mime || "image/jpeg" }
    );

    selectedFile = file;
    showPhoto(file);

    connection.send({ type: "transfer-complete" });

    receivedChunks = [];
    receivedInfo = null;

    message("Photo received successfully!");
    animate("connected");
    return;
  }

  if (data && data.type === "transfer-complete") {
    message("Photo delivered successfully!");
  }
}

// START APP
startPeer();
