import React, {
  ChangeEvent,
  FocusEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";

import type { SelectedStock, StockSuggestions, SuggestedStock } from "../../types";
import Api from "../../utils/api";
import { getNextHighlightedIndex, isImeComposing } from "../../utils/keyboard";
import { formatHeldShares } from "../../utils/recordEditor";
import { useLatestRef } from "../../utils/useLatestRef";
import { useMergedState } from "../../utils/useMergedState";
import { useScrollIntoViewAfterCommit } from "../../utils/useScrollIntoViewAfterCommit";
import { useStockSearch } from "../../utils/useStockSearch";
import { LoadFailedRow } from "../EmptyState/EmptyState";
import NoticeText from "../NoticeText/NoticeText";
import styles from "./StockPicker.module.scss";

export const PENDING_KEYWORD_MESSAGE = "請從搜尋結果選擇一檔股票";

export interface StockPickerHandle {
  focus: () => void;
}

interface Props {
  ref?: React.Ref<StockPickerHandle>;
  selectedStock: SelectedStock | null;
  onChange: (_stock: SelectedStock | null) => void;

  /** Called only when the user picks a stock, after `onChange`. */
  onSelect?: (_stock: SelectedStock) => void;

  /** Reports the search text that is left without a stock chosen for it (MKT-R20). */
  onPendingKeywordChange?: (_keyword: string) => void;

  /** Listed below the empty search box (REC-R22). */
  suggestions?: StockSuggestions | null;
  sidHeldSharesMap?: { [sid: string]: number };
  errorMessage?: string | null;
}

interface PickerState {
  searchKeyword: string;

  /** Null until the user moves the highlight away from where the list opens with it. */
  movedIndex: number | null;
  isFocused: boolean;
  isOpen: boolean;
  isChanging: boolean;
  isListDismissed: boolean;
  showSelectionPrompt: boolean;
}

const INITIAL_STATE: PickerState = {
  searchKeyword: "",
  movedIndex: null,
  isFocused: false,
  isOpen: false,
  isChanging: false,
  isListDismissed: false,
  showSelectionPrompt: false,
};

export default function StockPicker(props: Props) {
  const {
    ref,
    selectedStock,
    suggestions,
    sidHeldSharesMap,
    errorMessage,
    onChange,
    onPendingKeywordChange,
  } = props;
  const [state, setState, runAfterCommitCallbacks] =
    useMergedState<PickerState>(INITIAL_STATE);
  const search = useStockSearch(state.searchKeyword);
  const inputRef = useRef<HTMLInputElement>(null);
  const changeButtonRef = useRef<HTMLButtonElement>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reportedPendingKeywordRef = useRef("");
  const baseId = useId();
  const messageId = `${baseId}-message`;

  // The response with the stock's name and the callbacks that run after a commit read
  // the props and state of the latest render.
  const latestRenderRef = useLatestRef({ props, state });

  const focus = useCallback((): void => {
    const { props: latestProps, state: latestState } = latestRenderRef.current;
    if (Boolean(latestProps.selectedStock) && !latestState.isChanging) {
      changeButtonRef.current?.focus();
      return;
    }
    setState({ isFocused: true, isOpen: true }, () => inputRef.current?.focus());
  }, [latestRenderRef, setState]);

  useImperativeHandle(ref, () => ({ focus }), [focus]);

  const selectedSid = selectedStock?.sid;
  const selectedName = selectedStock?.name;
  useEffect(() => {
    if (!selectedSid || selectedName) return;
    const loadSelectedStockName = async (): Promise<void> => {
      try {
        const companyNameMap = await Api.sendRequest(
          `market/company-names?sids=${encodeURIComponent(selectedSid)}`,
          "get",
        );
        const latestProps = latestRenderRef.current.props;
        if (
          latestProps.selectedStock?.sid === selectedSid &&
          companyNameMap[selectedSid]
        ) {
          latestProps.onChange({ sid: selectedSid, name: companyNameMap[selectedSid] });
        }
      } catch {
        return;
      }
    };
    void loadSelectedStockName();
  }, [latestRenderRef, selectedSid, selectedName]);

  useLayoutEffect(() => () => clearTimeout(blurTimerRef.current), []);

  const isShowingSelectedStock = Boolean(selectedStock) && !state.isChanging;
  const pendingKeyword =
    selectedStock && !state.isChanging ? "" : state.searchKeyword.trim();

  useLayoutEffect(() => {
    if (pendingKeyword !== reportedPendingKeywordRef.current) {
      reportedPendingKeywordRef.current = pendingKeyword;
      onPendingKeywordChange?.(pendingKeyword);
    }
  });

  // A class component runs its setState callbacks after componentDidUpdate, so this
  // effect comes after the ones above.
  useLayoutEffect(runAfterCommitCallbacks);

  const message =
    state.showSelectionPrompt && pendingKeyword
      ? PENDING_KEYWORD_MESSAGE
      : (errorMessage ?? null);
  const suggestedOptions = suggestions?.stocks ?? [];
  const resultOptions: SuggestedStock[] =
    search?.status === "ready"
      ? search.stocks.map((stock) => ({
          sid: stock.sid,
          name: stock.name,
          heldShares: sidHeldSharesMap?.[stock.sid] ?? null,
        }))
      : [];
  const visibleOptions = search ? resultOptions : suggestedOptions;
  const isListVisible =
    state.isOpen &&
    !state.isListDismissed &&
    (search !== null || suggestedOptions.length > 0);

  // The search results highlight the first stock for Enter (MKT-R20).
  const defaultIndex = resultOptions.length > 0 ? 0 : -1;
  const highlightedIndex = isListVisible ? (state.movedIndex ?? defaultIndex) : -1;
  const getOptionId = (index: number): string => `${baseId}-option-${index}`;
  const activeOptionId =
    highlightedIndex < 0 ? undefined : getOptionId(highlightedIndex);
  const scrollIntoViewAfterCommit = useScrollIntoViewAfterCommit();

  const selectStock = (option: SuggestedStock): void => {
    const stock = { sid: option.sid, name: option.name };
    setState(INITIAL_STATE, () => latestRenderRef.current.props.onSelect?.(stock));
    onChange(stock);
  };

  const handleChangeStock = (): void => {
    setState(
      {
        searchKeyword: "",
        movedIndex: null,
        isChanging: true,
        isListDismissed: false,
        showSelectionPrompt: false,
      },
      focus,
    );
  };

  const handleSearchKeywordChange = (event: ChangeEvent<HTMLInputElement>): void => {
    setState({
      searchKeyword: event.target.value,
      movedIndex: null,
      isOpen: true,
      isListDismissed: false,
      showSelectionPrompt: false,
    });
  };

  const handleFocusInput = (): void => {
    if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    setState({ isFocused: true, isOpen: true, isListDismissed: false });
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    // The search goes on while the focus is on the 「重試」 below the input (MKT-R20).
    if (event.currentTarget.contains(event.relatedTarget)) return;
    blurTimerRef.current = setTimeout(() => {
      setState((previous) => {
        const hasKeyword = previous.searchKeyword.trim().length > 0;
        return {
          isOpen: false,
          movedIndex: null,
          isChanging: previous.isChanging && hasKeyword,
          showSelectionPrompt: hasKeyword,
        };
      });
    }, 100);
  };

  const moveHighlight = (offset: 1 | -1): void => {
    const optionCount = visibleOptions.length;
    if (optionCount === 0) return;
    const nextIndex = getNextHighlightedIndex(highlightedIndex, offset, optionCount);
    setState({ movedIndex: nextIndex, isListDismissed: false, isOpen: true });
    scrollIntoViewAfterCommit(getOptionId(nextIndex));
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (isImeComposing(event)) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveHighlight(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveHighlight(-1);
    } else if (event.key === "Enter") {
      // Enter only picks a stock; it never submits the editor (REC-R1, PLAN-R6).
      event.preventDefault();
      const highlighted = visibleOptions[highlightedIndex];
      if (highlighted) selectStock(highlighted);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (isImeComposing(event)) return;
    if (event.key === "Escape" && isListVisible) {
      // Chrome 159 clears a search input on Escape, which would open the list again
      // (REC-R13).
      event.preventDefault();

      // The focus may be on the 「重試」 that goes away with the list. Focusing the
      // input opens the list, so it comes first.
      inputRef.current?.focus();
      setState({ isListDismissed: true, movedIndex: null });
    }
  };

  const renderOptions = (
    options: SuggestedStock[],
    title?: string,
  ): React.ReactNode => {
    const titleId = `${baseId}-title`;
    return (
      <>
        {title && (
          <div className={styles.group_title} id={titleId}>
            {title}
          </div>
        )}
        <div
          // The suggested stocks start from the top after the user scrolls the results
          // and clears the text.
          key={title ?? "results"}
          className={styles.results}
          role="listbox"
          // Chrome 159 makes a list that scrolls a Tab stop, which would keep the focus
          // in the field and the list open (MKT-R20).
          tabIndex={-1}
          aria-labelledby={title ? titleId : undefined}
          aria-label={title ? undefined : "搜尋結果"}
        >
          {options.map((option, index) => {
            return (
              <button
                type="button"
                id={getOptionId(index)}
                key={option.sid}
                className={`${styles.result} ${
                  highlightedIndex === index ? styles.highlighted : ""
                }`}
                role="option"
                aria-selected={highlightedIndex === index}
                tabIndex={-1}
                // Not mouseenter: it also fires when an arrow key scrolls an option
                // under a still pointer, which would take the highlight away.
                onMouseMove={() => {
                  if (highlightedIndex !== index) setState({ movedIndex: index });
                }}
                onClick={() => selectStock(option)}
              >
                <span className={styles.result_stock}>
                  <span className={styles.result_sid}>{option.sid}</span>
                  <span className={styles.result_name}>{option.name}</span>
                </span>
                {option.heldShares !== null && (
                  <span className={styles.result_held_shares}>
                    {`庫存 ${formatHeldShares(option.heldShares)}`}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </>
    );
  };

  const renderSearchPanel = (): React.ReactNode => {
    if (!search) return renderOptions(suggestedOptions, suggestions?.title);
    if (search.status === "loading") {
      return <div className={styles.feedback}>正在搜尋股票</div>;
    }
    if (search.status === "failed") {
      const retry = (): void => {
        search.failure.retry();

        // The button goes away, and the panel closes when the focus leaves the field.
        inputRef.current?.focus();
      };
      return (
        <LoadFailedRow
          className={styles.load_error}
          message={
            <NoticeText
              notice={{ tone: "error", text: "目前無法搜尋股票，請稍後再試。" }}
              placement="inline"
              className={styles.load_error_message}
            />
          }
          failure={{ ...search.failure, retry }}
        />
      );
    }
    if (resultOptions.length > 0) return renderOptions(resultOptions);
    return (
      <div className={styles.feedback}>
        <strong>找不到符合的股票</strong>
        <span>請確認證券代號或名稱是否正確，或換個關鍵字再試一次。</span>
      </div>
    );
  };

  return (
    <div
      className={styles.main}
      data-keyboard-field
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <fieldset
        className={`${styles.field} ${state.isFocused ? styles.focused : ""} ${
          message ? styles.invalid : ""
        }`}
      >
        <legend className={state.isFocused ? styles.focused : ""}>股票</legend>
        {isShowingSelectedStock && selectedStock ? (
          <button
            type="button"
            ref={changeButtonRef}
            className={styles.selected_stock}
            onClick={handleChangeStock}
            onFocus={() => setState({ isFocused: true })}
            onBlur={() => setState({ isFocused: false })}
          >
            <span className={styles.selected_identity}>
              <span className={styles.selected_name}>
                {selectedStock.name ?? "正在載入股票名稱"}
              </span>
              <span className={styles.selected_sid}>{selectedStock.sid}</span>
            </span>
            <span className={styles.change_action}>更換</span>
          </button>
        ) : (
          <input
            ref={inputRef}
            aria-expanded={isListVisible}
            aria-label="股票"
            aria-activedescendant={activeOptionId}
            aria-describedby={message ? messageId : undefined}
            role="combobox"
            type="search"
            inputMode="search"
            autoComplete="off"
            placeholder="輸入證券代號或名稱"
            value={state.searchKeyword}
            onChange={handleSearchKeywordChange}
            onFocus={handleFocusInput}
            onBlur={() => setState({ isFocused: false })}
            onKeyDown={handleInputKeyDown}
          />
        )}
      </fieldset>
      {message && (
        <NoticeText
          notice={{ tone: "error", text: message }}
          id={messageId}
          className={styles.message}
        />
      )}
      {isListVisible && (
        <div
          className={styles.search_panel}
          // Keeps the focus in the input, because losing it closes the panel.
          onMouseDown={(event) => event.preventDefault()}
        >
          {renderSearchPanel()}
        </div>
      )}
    </div>
  );
}
