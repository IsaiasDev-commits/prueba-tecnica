import { Component, Input } from '@angular/core';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-empty-state',
  templateUrl: './empty-state.component.html',
  imports: [IconComponent],
})
export class EmptyStateComponent {
  @Input() title = 'Sin información';
  @Input() message = '';
  @Input() icon = 'inbox';
}
