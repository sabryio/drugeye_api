import { AlertCircle, Heart, Star, X } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import type { FavoriteRecord, FavoritesError } from "../hooks/useFavorites";
import type { DrugRecord } from "../rpc/contract";
import { recordKey } from "../lib/format";
import { TrayButton } from "./ComparisonTray";

interface FavoritesSectionProps {
  favorites: FavoriteRecord[];
  storeError: FavoritesError | null;
  onSelect: (record: DrugRecord) => void;
  onRemove: (record: DrugRecord) => void;
  isInTray: (record: DrugRecord) => boolean;
  onToggleTray: (record: DrugRecord) => void;
  trayIsFull: boolean;
}

export function FavoritesSection({
  favorites,
  storeError,
  onSelect,
  onRemove,
  isInTray,
  onToggleTray,
  trayIsFull,
}: FavoritesSectionProps) {
  return (
    <section
      className="sidebar-section favorites-section"
      aria-label="Favorite medicines"
    >
      <div className="sidebar-label-row">
        <p className="sidebar-label">Favorites</p>
        {storeError ? (
          <span
            className="favorites-error-badge"
            title="Favorites could not be saved to disk"
          >
            <AlertCircle size={12} aria-hidden="true" />
            Offline
          </span>
        ) : null}
      </div>

      {storeError === "load_failed" ? (
        <p className="sidebar-empty sidebar-empty-warn">
          <AlertCircle size={12} aria-hidden="true" />
          Favorites could not be loaded. They will not be saved this session.
        </p>
      ) : null}

      {favorites.length === 0 && storeError !== "load_failed" ? (
        <p className="sidebar-empty">
          Star a medicine to save it here across sessions.
        </p>
      ) : null}

      {favorites.length > 0 ? (
        <ul className="favorites-list">
          {favorites.map((fav) => {
            const key = recordKey(fav.record);
            return (
              <li key={key} className="favorites-item">
                <button
                  type="button"
                  className="favorites-item-btn"
                  onClick={() => onSelect(fav.record)}
                  title={`Select ${fav.record.name}`}
                >
                  <Heart
                    className="favorites-icon"
                    size={14}
                    aria-hidden="true"
                  />
                  <span className="favorites-name">{fav.record.name}</span>
                  {fav.record.price ? (
                    <span className="price-pill favorites-price">
                      {fav.record.price}
                    </span>
                  ) : null}
                </button>
                <TrayButton
                  isInTray={isInTray(fav.record)}
                  isFull={trayIsFull}
                  onToggle={() => onToggleTray(fav.record)}
                  name={fav.record.name}
                  size={12}
                />
                <Tooltip>
                  <TooltipTrigger
                    type="button"
                    className="icon-button favorites-remove"
                    aria-label={`Remove ${fav.record.name} from favorites`}
                    onClick={() => onRemove(fav.record)}
                  >
                    <X size={12} aria-hidden="true" />
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={6}>
                    Remove from favorites
                  </TooltipContent>
                </Tooltip>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

export function StarButton({
  isFavorite,
  onToggle,
  name,
  size = 15,
}: {
  isFavorite: boolean;
  onToggle: () => void;
  name: string;
  size?: number;
}) {
  const label = isFavorite
    ? `Remove ${name} from favorites`
    : `Add ${name} to favorites`;
  const tip = isFavorite ? "Remove from favorites" : "Add to favorites";
  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        className={`icon-button star-button${isFavorite ? " star-button-active" : ""}`}
        aria-label={label}
        aria-pressed={isFavorite}
        onClick={onToggle}
      >
        <Star size={size} aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        {tip}
      </TooltipContent>
    </Tooltip>
  );
}
