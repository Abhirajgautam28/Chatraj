import { useState, useEffect } from 'react';

/**
 * Types out the given strings one after another.
 * Exactly one timer is pending at any time and every state change schedules the next action,
 * so characters are never duplicated or skipped.
 */
export function useTypingEffect(
  textArray,
  {
    typingSpeed = 75,
    initialDelay = 0,
    pauseDuration = 1500,
    deletingSpeed = 30,
    loop = true,
    reverseMode = false,
    variableSpeed,
    onSentenceComplete,
    isVisible = true,
  } = {}
) {
  const [displayed, setDisplayed] = useState('');
  const [idx, setIdx] = useState(0);
  const [charPos, setCharPos] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!isVisible || !Array.isArray(textArray) || textArray.length === 0) return undefined;
    const source = textArray[idx] ?? '';
    const current = reverseMode ? [...source].reverse().join('') : source;
    const multiple = textArray.length > 1;

    let delay;
    let action;
    if (deleting) {
      if (displayed.length === 0) {
        delay = Math.min(pauseDuration, 500);
        action = () => {
          onSentenceComplete?.(textArray[idx], idx);
          setIdx((prev) => (prev + 1) % textArray.length);
          setCharPos(0);
          setDeleting(false);
        };
      } else {
        delay = deletingSpeed;
        action = () => setDisplayed((d) => d.slice(0, -1));
      }
    } else if (charPos < current.length) {
      delay = charPos === 0 ? initialDelay : (variableSpeed
        ? Math.random() * (variableSpeed.max - variableSpeed.min) + variableSpeed.min
        : typingSpeed);
      action = () => {
        setDisplayed(current.slice(0, charPos + 1));
        setCharPos(charPos + 1);
      };
    } else if (multiple && (loop || idx < textArray.length - 1)) {
      delay = pauseDuration;
      action = () => setDeleting(true);
    } else {
      return undefined; // finished
    }

    const timer = setTimeout(action, delay);
    return () => clearTimeout(timer);
  }, [idx, charPos, deleting, displayed, textArray, typingSpeed, deletingSpeed, pauseDuration, initialDelay, loop, reverseMode, variableSpeed, onSentenceComplete, isVisible]);

  return displayed;
}

export default useTypingEffect;
