import type { PayloadAction } from "@reduxjs/toolkit";
import { createSlice, nanoid } from "@reduxjs/toolkit";

import type { ToastMessage } from "../../types";

type Toast = ToastMessage & { id: string };

interface ToastState {
  toasts: Toast[];
}

const initialState: ToastState = { toasts: [] };

export const toastSlice = createSlice({
  name: "toasts",
  initialState,
  reducers: {
    /** Each toast closes itself after a while; see `ToastList`. */
    pushToast: {
      reducer: (state, action: PayloadAction<Toast>) => {
        state.toasts.push(action.payload);
      },
      prepare: (toast: ToastMessage) => ({ payload: { ...toast, id: nanoid() } }),
    },
    removeToast: (state, action: PayloadAction<string>) => {
      state.toasts = state.toasts.filter((toast) => toast.id !== action.payload);
    },
  },
});

export const { pushToast, removeToast } = toastSlice.actions;

export default toastSlice.reducer;
