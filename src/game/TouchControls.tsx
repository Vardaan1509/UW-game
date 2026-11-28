import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import styles from "./game.module.css";

export type TouchDir = "up" | "down" | "left" | "right";

interface TouchControlsProps {
  onPress: (dir: TouchDir) => void;
  onRelease: (dir: TouchDir) => void;
  onAction: () => void;
}

// On-screen D-pad and A button for touch devices. Holding a direction keeps
// the character walking, the same as holding a key.
const TouchControls = ({ onPress, onRelease, onAction }: TouchControlsProps) => {
  const dirButton = (dir: TouchDir, Icon: typeof ChevronUp) => (
    <button
      aria-label={dir}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        onPress(dir);
      }}
      onPointerUp={() => onRelease(dir)}
      onPointerCancel={() => onRelease(dir)}
      onPointerLeave={() => onRelease(dir)}
      className={styles.dpadButton}
    >
      <Icon className={styles.dpadIcon} />
    </button>
  );

  return (
    <div className={styles.touch}>
      <div className={styles.touchRow}>
        <div className={styles.dpad}>
          <div />
          {dirButton("up", ChevronUp)}
          <div />
          {dirButton("left", ChevronLeft)}
          <div className={styles.dpadCenter} />
          {dirButton("right", ChevronRight)}
          <div />
          {dirButton("down", ChevronDown)}
          <div />
        </div>

        <button
          aria-label="Talk or interact"
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            e.preventDefault();
            onAction();
          }}
          className={styles.actionButton}
        >
          A
        </button>
      </div>
    </div>
  );
};

export default TouchControls;
