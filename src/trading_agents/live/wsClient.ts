import {
  ModeGraphique,
  RECONNECT_BACKOFF_MS,
  WsIncomingMessage,
  WsOutgoingMessage,
} from './types.ts';

export type ConnectionState = 'CONNECTE' | 'RECONNEXION' | 'DECONNECTE';

export interface LiveSocketCallbacks {
  onMessage: (msg: WsOutgoingMessage) => void;
  onConnectionChange: (state: ConnectionState, attempt: number, nextDelayMs: number | null) => void;
}

/**
 * Connecteur WebSocket client avec reconnexion automatique à backoff (1, 2, 5, 10 s).
 */
export class LiveChartWsClient {
  private ws: WebSocket | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedManually = false;
  private lastSubscription: {
    actif: string;
    uniteTemps: '1h' | '4h' | '1d';
    mode: ModeGraphique;
    dateFigeeUTC?: string;
  } | null = null;

  private readonly url: string;
  private readonly callbacks: LiveSocketCallbacks;

  constructor(url: string, callbacks: LiveSocketCallbacks) {
    this.url = url;
    this.callbacks = callbacks;
  }

  public connect(): void {
    this.closedManually = false;
    this.openSocket();
  }

  private openSocket(): void {
    if (this.closedManually) return;

    try {
      const socket = new WebSocket(this.url);
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempt = 0;
        this.callbacks.onConnectionChange('CONNECTE', 0, null);
        if (this.lastSubscription) {
          this.send({ type: 'abonnement', ...this.lastSubscription });
        }
      };

      socket.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as WsOutgoingMessage;
          this.callbacks.onMessage(parsed);
        } catch {
          // Ignorer trame JSON malformée
        }
      };

      socket.onclose = () => {
        this.ws = null;
        if (!this.closedManually) {
          this.scheduleReconnect();
        } else {
          this.callbacks.onConnectionChange('DECONNECTE', this.reconnectAttempt, null);
        }
      };

      socket.onerror = () => {
        // La fermeture déclenchera scheduleReconnect
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.closedManually) return;
    const idx = Math.min(this.reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1);
    const delayMs = RECONNECT_BACKOFF_MS[idx];
    this.reconnectAttempt++;
    this.callbacks.onConnectionChange('RECONNEXION', this.reconnectAttempt, delayMs);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.openSocket();
    }, delayMs);
  }

  /**
   * Simule une coupure réseau (ex. test de résilience) et déclenche la reconnexion backoff.
   */
  public simulateDisconnect(): void {
    if (this.ws) {
      this.ws.close();
    } else {
      this.scheduleReconnect();
    }
  }

  public subscribe(
    actif: string,
    uniteTemps: '1h' | '4h' | '1d',
    mode: ModeGraphique,
    dateFigeeUTC?: string
  ): void {
    this.lastSubscription = { actif, uniteTemps, mode, dateFigeeUTC };
    this.send({ type: 'abonnement', actif, uniteTemps, mode, dateFigeeUTC });
  }

  public unsubscribe(actif: string): void {
    if (this.lastSubscription?.actif === actif) {
      this.lastSubscription = null;
    }
    this.send({ type: 'desabonnement', actif });
  }

  public send(msg: WsIncomingMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public close(): void {
    this.closedManually = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.callbacks.onConnectionChange('DECONNECTE', 0, null);
  }
}

/**
 * Calcule le délai de reconnexion pour une tentative donnée (1, 2, 5, 10 s).
 */
export function getReconnectBackoffDelayMs(attemptIndex: number): number {
  const clamped = Math.max(0, Math.min(attemptIndex, RECONNECT_BACKOFF_MS.length - 1));
  return RECONNECT_BACKOFF_MS[clamped];
}
