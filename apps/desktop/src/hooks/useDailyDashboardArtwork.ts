import { useEffect, useState } from 'react';
import { dashboardArtworkIndex, dashboardArtworks, nextLocalMidnight } from '../services/dashboardArtwork';

export function useDailyDashboardArtwork() {
  const [index, setIndex] = useState(() => dashboardArtworkIndex(new Date()));
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const now = new Date();
      setIndex(dashboardArtworkIndex(now));
      timer = window.setTimeout(refresh, Math.max(1000, nextLocalMidnight(now) - now.getTime()));
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return dashboardArtworks[index];
}
