import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { terminalFont, terminalTheme } from "../terminal/TerminalDock";
import type { LoginStream } from "./login-stream";

/** The login program's own terminal, attached to a stream the sign-in dialog started. */
export function LoginTerminal({ stream, label }: { stream: LoginStream; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const terminal = new Terminal({
      cursorBlink: true,
      fontFamily: terminalFont(),
      fontSize: 12,
      lineHeight: 1.2,
      scrollback: 1000,
      theme: terminalTheme(),
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(node);
    const refit = () => { try { fit.fit(); } catch { /* Not laid out yet. */ } };
    refit();
    const detach = stream.attach((data) => terminal.write(data));
    const input = terminal.onData((data) => stream.input(data));
    const resize = terminal.onResize(({ cols, rows }) => stream.resize(cols, rows));
    stream.resize(terminal.cols, terminal.rows);
    const observer = new ResizeObserver(refit);
    observer.observe(node);
    terminal.focus();
    return () => {
      observer.disconnect();
      input.dispose();
      resize.dispose();
      detach();
      terminal.dispose();
    };
  }, [stream]);
  return <div className="login-terminal" ref={host} role="group" aria-label={label} data-keyboard-passthrough="" />;
}
