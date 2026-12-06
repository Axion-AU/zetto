// Minimal ambient declarations for browser-capability globals that are not in
// the standard TypeScript DOM library. Production code still guards every one
// of these at runtime; these declarations only let checkJs see the shape.

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionLike;
}

interface Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
  zettoAnalytics?: any;
  zettoCoach?: any;
  Zetto?: any;
  umami?: any;
  doNotTrack?: string;
  globalPrivacyControl?: boolean;
}

interface Navigator {
  msDoNotTrack?: string;
  globalPrivacyControl?: boolean;
}
