import { useCallback } from "react";
import { useNavigate } from "react-router";

/**
 * Goes back to the page the reader came from; to the home page when this
 * one was opened directly (a link, a new tab), where there is no page of
 * the site to go back to. React Router counts its pages in `history.state`.
 */
export function useGoBack() {
  const navigate = useNavigate();
  return useCallback(() => {
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate("/");
  }, [navigate]);
}
