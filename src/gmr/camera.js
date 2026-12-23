// "Take a photo" on /gmr/: a dialog with a live camera preview that hands back
// one full-resolution frame as an image file. Nothing is recorded or stored.

const $ = (id) => document.getElementById(id);
const ui = {
  open: $('camera'),
  dialog: $('camera-dialog'),
  video: $('camera-video'),
  status: $('camera-status'),
  shoot: $('camera-shoot'),
  flip: $('camera-flip'),
  close: $('camera-close'),
};

let stream = null;
let request = 0; // goes up on every start and stop, so a late answer to an old request is dropped

function setStatus(text, kind = '') {
  ui.status.textContent = text;
  ui.status.dataset.kind = kind;
}

function explain(e) {
  switch (e?.name) {
    case 'NotAllowedError':
      return "Error: this page isn't allowed to use the camera. Allow it in the browser's site settings, then try again.";
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Error: no camera found on this device. Close this and choose a photo instead.';
    case 'NotReadableError':
    case 'AbortError':
      return "Error: the camera didn't start. Another app may be using it: close that app, then try again.";
    default:
      return `Error: the camera didn't start. ${e?.message || e}`;
  }
}

function stop() {
  request++;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  ui.video.srcObject = null;
  ui.video.hidden = true;
  ui.shoot.disabled = true;
  ui.flip.disabled = true;
}

async function start(which) {
  stop();
  const mine = request;
  setStatus('Starting the camera…', 'busy');
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 1920 }, height: { ideal: 1080 }, ...which },
    });
    if (mine !== request) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = s;
    const [track] = s.getVideoTracks();
    track.addEventListener('ended', () => {
      if (stream !== s) return;
      stop();
      setStatus('Error: the camera stopped. Close this and open it again.', 'error');
    });
    ui.video.srcObject = s;
    // People expect a mirror from a camera that faces them. Only the preview is flipped.
    const mirrored = track.getSettings().facingMode !== 'environment';
    ui.video.classList.toggle('mirrored', mirrored);
    await ui.video.play();
    // Device ids are only filled in once the camera is allowed.
    const cameras = await listCameras();
    if (mine !== request) return;
    ui.video.hidden = false;
    ui.flip.hidden = cameras.length < 2;
    ui.flip.disabled = false;
    ui.shoot.disabled = false;
    setStatus(mirrored ? "The preview is mirrored; the photo won't be." : '');
    ui.shoot.focus();
  } catch (e) {
    if (mine !== request) return;
    console.error(e);
    stop();
    setStatus(explain(e), 'error');
  }
}

async function listCameras() {
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
}

async function flip() {
  const mine = request;
  const { facingMode, deviceId } = stream.getVideoTracks()[0].getSettings();
  // Phones: swap front and back, and let the phone pick among its back lenses.
  if (facingMode) return start({ facingMode: facingMode === 'environment' ? 'user' : 'environment' });
  // Computers: step through the webcams.
  const cameras = await listCameras();
  if (mine !== request || !cameras.length) return;
  const next = cameras[(cameras.findIndex((c) => c.deviceId === deviceId) + 1) % cameras.length];
  start({ deviceId: { exact: next.deviceId } });
}

async function shoot(onPhoto) {
  const mine = request;
  ui.shoot.disabled = true;
  const canvas = document.createElement('canvas');
  canvas.width = ui.video.videoWidth;
  canvas.height = ui.video.videoHeight;
  canvas.getContext('2d').drawImage(ui.video, 0, 0);
  // PNG, so the model sees the frame without another round of compression.
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
  if (mine !== request) return;
  if (!blob) {
    ui.shoot.disabled = false;
    setStatus("Error: couldn't take the photo. Try again.", 'error');
    return;
  }
  ui.dialog.close();
  onPhoto(new File([blob], 'camera-photo.png', { type: 'image/png' }));
}

/** Shows the "Take a photo" button where the browser has a camera API. */
export function setupCamera(onPhoto) {
  if (!navigator.mediaDevices?.getUserMedia) return;
  ui.open.hidden = false;
  ui.open.addEventListener('click', () => {
    ui.flip.hidden = true;
    ui.dialog.showModal();
    start({ facingMode: 'user' });
  });
  ui.shoot.addEventListener('click', () => shoot(onPhoto));
  ui.flip.addEventListener('click', flip);
  ui.close.addEventListener('click', () => ui.dialog.close());
  // Also covers Escape: the camera is off whenever the dialog is closed.
  ui.dialog.addEventListener('close', stop);
}
