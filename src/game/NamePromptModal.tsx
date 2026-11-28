import { useEffect, useRef, useState } from "react";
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
    inputRef.current?.focus();
  }, []);

  const submit = () => {
    if (trimmed) onSubmit(trimmed);
  };

  return (
    <div className={styles.modalOverlay}>
      <div className={`${styles.modal} ${styles.nameModal}`}>
        <div className={styles.nameHeader}>
          <p className={styles.eyebrow}>{eyebrow}</p>
          <h2 className={styles.modalTitle}>{title}</h2>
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
        <p className={styles.nameFooter}>{footer}</p>
      </div>
    </div>
  );
};

export default NamePromptModal;
