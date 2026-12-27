import axios from "axios";
import { env } from "../config/env.js";

export const TOKEN_STORAGE_KEY = "krikbuzz_auth_token";
export const USER_STORAGE_KEY = "krikbuzz_auth_user";

const apiClient = axios.create({
  baseURL: env.apiBaseUrl,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const requestUrl = String(error.config?.url || "");
    if (
      status === 401 &&
      !requestUrl.includes("/auth/login") &&
      !requestUrl.includes("/auth/signup")
    ) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
      window.dispatchEvent(new CustomEvent("krikbuzz:auth-expired"));
    }

    const rawDetail = error.response?.data?.detail;
    const message =
      typeof rawDetail === "string"
        ? rawDetail
        : Array.isArray(rawDetail)
          ? rawDetail.map((d) => d.msg || "Invalid input").join(", ")
          : error.message || "Request failed";

    const wrapped = new Error(message);
    wrapped.status = status;
    return Promise.reject(wrapped);
  }
);

export default apiClient;
