import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-skeleton',
  templateUrl: './skeleton.component.html',
})
export class SkeletonComponent {
  @Input() rows = 5;
  readonly widths = [92, 78, 86, 64, 88, 72];
  get rowsArray(): number[] { return Array.from({ length: this.rows }, (_, i) => i); }
}
