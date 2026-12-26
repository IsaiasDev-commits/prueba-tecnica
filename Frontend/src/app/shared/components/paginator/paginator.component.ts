import { Component, EventEmitter, Input, Output } from '@angular/core';

/** Paginación en el cliente para tablas extensas (no altera los datos ni los filtros de la API). */
@Component({
  selector: 'app-paginator',
  templateUrl: './paginator.component.html',
})
export class PaginatorComponent {
  @Input() total = 0;
  @Input() page = 1;
  @Input() pageSize = 25;
  @Output() pageChange = new EventEmitter<number>();

  get pages(): number { return Math.max(1, Math.ceil(this.total / this.pageSize)); }
  get from(): number { return this.total === 0 ? 0 : (this.page - 1) * this.pageSize + 1; }
  get to(): number { return Math.min(this.total, this.page * this.pageSize); }

  go(page: number): void { this.pageChange.emit(Math.min(Math.max(1, page), this.pages)); }
}
