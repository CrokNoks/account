'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Sous-ensemble de l'API Web Speech utilisé ici (absente des types DOM standard). */
interface RecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type SpeechStatus = 'unsupported' | 'idle' | 'listening' | 'denied' | 'failed';

/**
 * Dictée en français (fr-FR). `unsupported` : le navigateur n'a pas de reconnaissance
 * vocale ; `denied` : micro refusé ; `failed` : autre erreur (rien entendu, réseau…).
 * Dans ces trois cas l'écran propose de taper la phrase.
 */
export function useSpeechRecognition(onTranscript: (text: string) => void) {
  const [state, setStatus] = useState<SpeechStatus>('idle');
  // Détection côté navigateur seulement (rendu serveur : « pris en charge », pas de différence à l'hydratation).
  const supported = useSyncExternalStore(
    () => () => {},
    () => recognitionConstructor() !== null,
    () => true,
  );
  const status: SpeechStatus = supported ? state : 'unsupported';
  const recognition = useRef<Recognition | null>(null);
  const callback = useRef(onTranscript);
  useEffect(() => {
    callback.current = onTranscript;
  });

  useEffect(() => () => recognition.current?.stop(), []);

  const start = useCallback(() => {
    const Ctor = recognitionConstructor();
    if (!Ctor) return;
    const instance = new Ctor();
    instance.lang = 'fr-FR';
    instance.continuous = false;
    instance.interimResults = false;
    instance.onresult = (event) => {
      const text = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? '')
        .join(' ')
        .trim();
      if (text) callback.current(text);
    };
    instance.onerror = (event) => {
      setStatus(event.error === 'not-allowed' || event.error === 'service-not-allowed' ? 'denied' : 'failed');
    };
    instance.onend = () => setStatus((current) => (current === 'listening' ? 'idle' : current));
    recognition.current = instance;
    setStatus('listening');
    try {
      instance.start();
    } catch {
      setStatus('failed');
    }
  }, []);

  const stop = useCallback(() => recognition.current?.stop(), []);

  return { status, start, stop };
}
