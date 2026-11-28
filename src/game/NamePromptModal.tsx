import React, { useEffect, useRef, useState } from "react";
import styles from "./game.module.css";

const MAX_NAME_LENGTH = 16;

interface NamePromptModalProps {
  eyebrow: string;
  title: string;
  footer: string;
  buttonLabel: string;
  onSubmit: (name: string) => void;
}

const NamePromptModal = ({ eyebrow, title, footer, buttonLabel, onSubmit }: NamePromptModalProps) => {
  const [name, setName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const trimmed = name.trim();

  useEffect(() => {
    // Without preventScroll, focusing jumps the page down to the game.
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const submit = () => {
    if (trimmed) onSubmit(trimmed);
  };

  return (
    <div className={styles.modalOverlay}>
      <div className={`${styles.modal} ${styles.nameModal}`}>
        <div className={styles.nameHeader}>
          <div className={styles.eyebrow}>{eyebrow}</div>
          <div className={styles.modalTitle}>{title}</div>
        </div>
        <input
          ref={inputRef}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
          }}
          maxLength={MAX_NAME_LENGTH}
          placeholder="Enter your name"
          autoComplete="off"
          autoCapitalize="words"
          spellCheck={false}
          className={styles.nameInput}
        />
        <div className={styles.nameActions}>
          <button onClick={submit} disabled={!trimmed} className={styles.startButton}>
            {buttonLabel}
          </button>
        </div>
        <div className={styles.nameFooter}>{footer}</div>
      </div>
    </div>
  );
};

export default NamePromptModal;
