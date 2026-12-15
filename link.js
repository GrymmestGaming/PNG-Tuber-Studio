// The Discord Link is a separate program on this PC. It knows who is talking in
// one Discord call and sends that over a local socket. The app only reads it:
// no audio comes in here, and nothing leaves this PC.
//
// The Link gives a talking flag, not a loudness. So a slot is either quiet or
// talking, and the drawing makes a talking movement of its own.

const LINK_URL = 'ws://127.0.0.1:45914';
// The Link pings every five seconds. Three misses mean it is gone.
export const LINK_QUIET_MS = 15000;
const LINK_RETRY_MS = 4000;

export function createLink(onChange) {
  const link = {
    // off means no Link. Every other word comes from the Link itself.
    status: 'off',
    connected: false,
    people: [],
    lastAt: 0,
  };
  let socket = null;
  let retryTimer = 0;

  // The person who drives one voice, or null when the slot is free.
  link.personInSlot = (slot) => link.people.find((p) => Number(p.slot) === Number(slot)) || null;

  const changed = () => onChange();

  function quietAll() {
    let moved = false;
    link.people.forEach((p) => {
      if (p.speaking) {
        p.speaking = false;
        moved = true;
      }
    });
    return moved;
  }

  function cleanPerson(p) {
    const slot = Number(p.slot);
    return {
      id: String(p.id),
      name: String(p.name || 'Someone').slice(0, 20),
      // Slot 2, 3 and 4 are the three extra avatars. Voice 1 is always the mic.
      slot: slot === 2 || slot === 3 || slot === 4 ? slot : null,
      speaking: link.status === 'in-call' && !!p.speaking,
      you: !!p.you,
    };
  }

  function handle(msg) {
    if (!msg || typeof msg !== 'object' || Number(msg.v) !== 1) return;
    link.lastAt = Date.now();
    const type = String(msg.type || '');
    let moved = false;

    if (type === 'state') {
      link.status = typeof msg.status === 'string' ? msg.status : link.status;
      link.people = (Array.isArray(msg.people) ? msg.people : [])
        .filter((p) => p && p.id)
        .map(cleanPerson);
      moved = true;
    } else if (type === 'speaking') {
      const person = link.people.find((p) => p.id === String(msg.id));
      if (person) {
        const speaking = !!msg.speaking && link.status === 'in-call';
        if (person.speaking !== speaking) {
          person.speaking = speaking;
          moved = true;
        }
      }
    } else if (type === 'join') {
      const person = msg.person && msg.person.id ? cleanPerson(msg.person) : null;
      if (person && !link.people.some((p) => p.id === person.id)) {
        link.people.push(person);
        moved = true;
      }
    } else if (type === 'leave') {
      const before = link.people.length;
      link.people = link.people.filter((p) => p.id !== String(msg.id));
      moved = link.people.length !== before;
    } else if (type === 'status') {
      link.status = typeof msg.status === 'string' ? msg.status : link.status;
      // A call that ends takes every mouth with it. The Link also stops
      // watching the people who stayed, so their leave never comes. Clear
      // the list here, and let the next state message bring the new call.
      if (link.status !== 'in-call') {
        quietAll();
        link.people = [];
      }
      moved = true;
    }
    // A ping says the Link is alive and nothing else.

    if (moved) changed();
  }

  function schedule() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, LINK_RETRY_MS);
  }

  function connect() {
    let ws;
    try {
      ws = new WebSocket(LINK_URL);
    } catch (err) {
      schedule();
      return;
    }
    socket = ws;
    ws.onopen = () => {
      link.connected = true;
      link.lastAt = Date.now();
      // Until the first message says otherwise, wait for a call.
      link.status = 'no-call';
      changed();
    };
    ws.onmessage = (event) => {
      let msg = null;
      try {
        msg = JSON.parse(String(event.data));
      } catch (err) {
        return;
      }
      handle(msg);
    };
    // The Link is a separate program. When it is not there, that is not an error.
    ws.onerror = () => {};
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      link.connected = false;
      link.status = 'off';
      link.people = [];
      changed();
      schedule();
    };
  }

  // A quiet call and a dead Link look the same, so the clock decides.
  setInterval(() => {
    if (!link.connected) return;
    if (Date.now() - link.lastAt <= LINK_QUIET_MS) return;
    if (link.status === 'discord-closed' && !quietAll()) return;
    link.status = 'discord-closed';
    quietAll();
    changed();
  }, 3000);

  link.start = () => {
    if (!socket) connect();
  };

  return link;
}
