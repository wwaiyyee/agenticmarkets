"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

export function WalletDialog({ title, onClose, children, account = false }: { title: string; onClose: () => void; children: ReactNode; account?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Removing the dialog removes it from the top layer. Do not call close in
    // effect cleanup: Strict Mode replays effects and would dismiss the open dialog.
  }, []);
  return createPortal(<dialog ref={dialog} className={`wallet-dialog${account ? " wallet-dialog-account" : ""}`} aria-labelledby={titleId} onClose={onClose} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <div className="wallet-dialog-body">
      <button type="button" className="wallet-dialog-close" aria-label="Close dialog" onClick={() => dialog.current?.close()}>×</button>
      <h2 id={titleId} className={account ? "sr-only" : "wallet-dialog-title"}>{title}</h2>
      {children}
    </div>
  </dialog>, document.body);
}
