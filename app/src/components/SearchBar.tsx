import type { FormEvent } from "react";
import {
  ChevronDown,
  Info,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
import { Button } from "@ui-sdk/react/button";
import {
  Input,
  InputClear,
  InputGroup,
} from "@ui-sdk/react/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check } from "lucide-react";
import {
  EXAMPLE_TERMS,
  SEARCH_MODES,
  SEARCH_MODE_BY_VALUE,
  isSearchButton,
} from "../lib/constants";
import type { SearchButton } from "../lib/api";

const MODE_ITEMS = SEARCH_MODES.map((mode) => ({
  value: mode.value,
  label: mode.label,
}));

interface SearchBarProps {
  term: string;
  onTermChange: (value: string) => void;
  mode: SearchButton;
  onModeChange: (mode: SearchButton) => void;
  pending: boolean;
  onSubmit: () => void;
  onExample: (term: string) => void;
  inputId: string;
}

export function SearchBar({
  term,
  onTermChange,
  mode,
  onModeChange,
  pending,
  onSubmit,
  onExample,
  inputId,
}: SearchBarProps) {
  const activeMode = SEARCH_MODE_BY_VALUE[mode];
  const canSubmit = term.trim().length > 0 && !pending;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (canSubmit) onSubmit();
  };

  return (
    <section className="search-card" aria-label="Search DrugEye">
      <form className="search-form" onSubmit={handleSubmit} role="search">
        <InputGroup className="search-input-group">
          <Search className="search-input-icon" size={16} aria-hidden="true" />
          <Input
            id={inputId}
            className="search-input"
            type="text"
            value={term}
            onValueChange={(value) => onTermChange(value)}
            placeholder="Search medicines, generics, or a gname code…"
            aria-label="Search DrugEye"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="search"
          />
          <kbd className="kbd-hint" aria-hidden="true">
            Ctrl K
          </kbd>
          <InputClear className="input-clear" aria-label="Clear search term">
            <X size={14} aria-hidden="true" />
          </InputClear>
        </InputGroup>

        <Select
          items={MODE_ITEMS}
          value={mode}
          onValueChange={(value) => {
            if (value && isSearchButton(value)) onModeChange(value);
          }}
        >
          <SelectTrigger
            className="select-trigger mode-select-trigger"
            aria-label="Search button mode"
          >
            <SelectValue />
            <ChevronDown
              className="select-chevron"
              size={15}
              aria-hidden="true"
            />
          </SelectTrigger>
          <SelectContent className="select-content mode-select-content">
            {SEARCH_MODES.map((item) => (
              <SelectItem
                key={item.value}
                value={item.value}
                className="select-item"
              >
                <span className="select-item-copy">
                  <span className="select-item-label">{item.label}</span>
                  <span className="select-item-hint">{item.postedField}</span>
                </span>
                <SelectItemIndicator className="select-item-indicator">
                  <Check size={14} aria-hidden="true" />
                </SelectItemIndicator>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          type="submit"
          className="primary-button search-submit"
          disabled={!canSubmit}
          pendingAnnouncement="Searching DrugEye"
          aria-busy={pending}
        >
          {pending ? (
            <LoaderCircle
              className="spin"
              size={16}
              aria-hidden="true"
            />
          ) : (
            <Search size={16} aria-hidden="true" />
          )}
          <span>{pending ? "Searching…" : "Search"}</span>
        </Button>
      </form>

      <div className="search-helper">
        <div className="mode-description">
          <Info size={13} aria-hidden="true" />
          <span className="mode-description-text">{activeMode.description}</span>
          <code className="post-field">{activeMode.postedField}</code>
        </div>
        <div className="examples" aria-label="Example searches">
          <span className="examples-label">Try</span>
          {EXAMPLE_TERMS.map((example) => (
            <Button
              key={example}
              type="button"
              className="chip-button"
              disabled={pending}
              onClick={() => onExample(example)}
            >
              {example}
            </Button>
          ))}
        </div>
      </div>
    </section>
  );
}
