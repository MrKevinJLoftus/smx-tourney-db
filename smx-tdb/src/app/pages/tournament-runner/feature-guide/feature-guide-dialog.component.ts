import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { SharedModule } from '../../../shared/shared.module';
import { FEATURES, STAGES, Stage } from './features';

/** Describes what the runner can do, opened at the stage the user is on. */
@Component({
  selector: 'app-feature-guide-dialog',
  imports: [SharedModule],
  template: `
    <h2 mat-dialog-title>What you can do here</h2>
    <mat-dialog-content>
      <mat-accordion>
        @for (group of groups; track group.id) {
          <mat-expansion-panel [expanded]="group.id === data.stage">
            <mat-expansion-panel-header>
              <mat-panel-title>{{ group.label }}</mat-panel-title>
            </mat-expansion-panel-header>
            <dl>
              @for (feature of group.features; track feature.title) {
                <dt>{{ feature.title }}</dt>
                <dd>{{ feature.description }}</dd>
              }
            </dl>
          </mat-expansion-panel>
        }
      </mat-accordion>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  styles: `
    mat-dialog-content { max-width: 560px; line-height: 1.5; }
    dl { margin: 0; }
    dt { font-weight: 500; }
    dd { margin: 0 0 12px; opacity: 0.8; }
  `,
})
export class FeatureGuideDialogComponent {
  readonly data = inject<{ stage: Stage }>(MAT_DIALOG_DATA);
  readonly groups = STAGES.map((stage) => ({
    ...stage,
    features: FEATURES.filter((feature) => feature.stage === stage.id),
  }));
}
