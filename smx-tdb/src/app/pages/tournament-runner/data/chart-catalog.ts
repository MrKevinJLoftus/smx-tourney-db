import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Chart, Rules, SongPick, drawCharts, isAllowedChart } from 'tourney-engine';
import { environment } from '../../../../environments/environment';
import { newId } from './ids';
import { request } from './server-tournament-store';

/** The site's songs and charts. Read once, then kept while the runner is open. */
@Injectable()
export class ChartCatalog {
  private readonly http = inject(HttpClient);
  private charts?: Promise<Chart[]>;

  /** Charts that a round's rules allow, without songs that are already in the match. */
  async allowed(rules: Rules, usedSongIds: number[] = []): Promise<Chart[]> {
    this.charts ??= request(this.http.get<Chart[]>(`${environment.apiUrl}/song/charts`));
    try {
      return (await this.charts).filter((c) => isAllowedChart(rules, c) && !usedSongIds.includes(c.songId));
    } catch (error) {
      // Try again next time instead of remembering the failure.
      this.charts = undefined;
      throw error;
    }
  }

  /** Picks charts at random, never two of the same song. */
  async draw(rules: Rules, count: number, usedSongIds: number[] = []): Promise<SongPick[]> {
    const pool = await this.allowed(rules, usedSongIds);
    const bySong = new Map<number, Chart>();
    for (const chart of pool.length ? drawCharts(pool, pool.length) : []) {
      if (!bySong.has(chart.songId)) bySong.set(chart.songId, chart);
    }
    if (bySong.size < count) {
      throw new Error(`Only ${bySong.size} songs fit this round's difficulty and levels, but it needs ${count}.`);
    }
    return [...bySong.values()].slice(0, count).map((chart) => ({ id: newId(), chart }));
  }
}
