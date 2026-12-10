import { useMemo, useRef, useState } from "react";
import styles from "./AutocompleteInput.module.css";

const AutocompleteInput = ({ suggestions, value, onChange, name, placeholder }) => {
  const [showSuggestions, setShowSuggestions] = useState(false);
  const inputRef = useRef(null);
  const filteredSuggestions = useMemo(() => {
    if (!showSuggestions || !value) return [];

    const query = value.toLowerCase();
    const prefixes = [];
    const otherMatches = [];

    for (const suggestion of suggestions) {
      if (typeof suggestion !== "string") continue;
      const address = suggestion.toLowerCase();
      if (address.startsWith(query)) prefixes.push(suggestion);
      else if (address.includes(query)) otherMatches.push(suggestion);
    }

    return [...prefixes, ...otherMatches];
  }, [showSuggestions, suggestions, value]);

  const choose = (suggestion) => {
    onChange({ target: { name, value: suggestion } });
    inputRef.current?.focus();
    setShowSuggestions(false);
  };

  return (
    <div className={styles.autocompleteContainer}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setShowSuggestions(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && showSuggestions) {
          inputRef.current?.focus();
          setShowSuggestions(false);
        }
      }}>
      <input
        ref={inputRef}
        type="text"
        name={name}
        value={value}
        onChange={(event) => {
          onChange(event);
          setShowSuggestions(true);
        }}
        onFocus={() => setShowSuggestions(true)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={styles.inputField}
        autoComplete="off"
      />
      {filteredSuggestions.length > 0 && (
        <ul className={styles.suggestionsList} aria-label="Address suggestions">
          {filteredSuggestions.map((suggestion) => (
            <li key={suggestion}>
              <button type="button" onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(suggestion)}>{suggestion}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default AutocompleteInput;
