"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Mic, MicOff } from "lucide-react";
import { useTheme } from "next-themes";
import { useMicrophone, VoiceRing, type VoiceOrbState } from "voice-ring";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePrefersReducedMotion } from "@/lib/use-prefers-reduced-motion";

interface VoiceModeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function VoiceModeDialog({ open, onOpenChange }: VoiceModeDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md gap-5 p-4 sm:p-6">
          <DialogHeader className="pr-8">
            <DialogTitle>Voice Mode</DialogTitle>
            <DialogDescription>
              Visualize microphone input locally. Audio is not transcribed or sent to Gemini.
            </DialogDescription>
          </DialogHeader>
          <VoiceMode />
        </DialogContent>
      )}
    </Dialog>
  );
}

export function VoiceMode() {
  const microphone = useMicrophone({ autoStart: false });
  const { resolvedTheme } = useTheme();
  const prefersReducedMotion = usePrefersReducedMotion();
  const [ringSize, setRingSize] = useState(240);
  const [startError, setStartError] = useState<string | null>(null);
  const stopMicrophoneRef = useRef(microphone.stop);
  stopMicrophoneRef.current = microphone.stop;

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 640px)");
    const updateSize = () => setRingSize(mediaQuery.matches ? 184 : 240);

    updateSize();
    mediaQuery.addEventListener("change", updateSize);
    return () => mediaQuery.removeEventListener("change", updateSize);
  }, []);

  useEffect(() => () => stopMicrophoneRef.current(), []);

  const ringState: VoiceOrbState =
    microphone.state === "live"
      ? "listening"
      : microphone.state === "requesting"
        ? "processing"
        : "idle";

  const errorMessage =
    startError ??
    (microphone.state === "denied"
      ? "Microphone permission was denied. Allow access in your browser settings, then try again."
      : microphone.state === "unsupported"
        ? "This browser does not support microphone capture."
        : microphone.state === "error"
          ? microphone.error?.message ?? "The microphone could not be started."
          : null);

  const startListening = async () => {
    setStartError(null);
    try {
      await microphone.start();
    } catch (error) {
      setStartError(
        error instanceof Error
          ? error.message
          : "The microphone could not be started."
      );
    }
  };

  const stopListening = () => {
    microphone.stop();
    setStartError(null);
  };

  const status =
    microphone.state === "live"
      ? "Listening — microphone levels are visualized on this device."
      : microphone.state === "requesting"
        ? "Waiting for microphone permission…"
        : "Idle — the microphone is off.";

  return (
    <div className="flex flex-col items-center gap-4">
      <div
        className="flex w-full items-center justify-center overflow-visible"
        data-voice-state={ringState}
      >
        <VoiceRing
          type="mono"
          size={ringSize}
          state={ringState}
          stream={microphone.stream ?? undefined}
          theme={resolvedTheme === "light" ? "light" : "dark"}
          speed={0.8}
          paused={prefersReducedMotion}
          aria-hidden="true"
        />
      </div>

      <p className="text-center text-sm text-muted-foreground" role="status" aria-live="polite">
        {status}
      </p>

      {errorMessage && (
        <Alert variant="destructive" className="w-full">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      <div className="flex w-full justify-center gap-2">
        {microphone.state === "live" ? (
          <Button type="button" variant="outline" onClick={stopListening}>
            <MicOff className="h-4 w-4" />
            Stop Listening
          </Button>
        ) : (
          <Button
            type="button"
            onClick={startListening}
            disabled={
              microphone.state === "requesting" ||
              microphone.state === "unsupported"
            }
          >
            <Mic className="h-4 w-4" />
            {microphone.state === "requesting"
              ? "Requesting Microphone…"
              : "Start Listening"}
          </Button>
        )}
      </div>

      <p className="max-w-sm text-center text-xs leading-relaxed text-muted-foreground">
        This mode only visualizes local microphone levels. It does not provide speech
        recognition, send audio to the AI service, or play assistant speech.
      </p>
    </div>
  );
}
