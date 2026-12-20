import '@testing-library/jest-dom'

// jsdom does not implement the modal methods of <dialog>; the project dialogs open with showModal() and close with
// close(), so give them the observable part of the behavior: the `open` attribute and the `close` event.
if (typeof HTMLDialogElement !== 'undefined') {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open')
      this.dispatchEvent(new Event('close'))
    }
  }
}

// jsdom does not implement the Popover API either. The undo toast host is a popover="manual" element shown with
// showPopover(), so give it the observable part: a data attribute that says whether it is showing.
if (typeof HTMLElement !== 'undefined') {
  if (!HTMLElement.prototype.showPopover) {
    HTMLElement.prototype.showPopover = function showPopover(this: HTMLElement) {
      this.setAttribute('data-popover-open', 'true')
    }
  }
  if (!HTMLElement.prototype.hidePopover) {
    HTMLElement.prototype.hidePopover = function hidePopover(this: HTMLElement) {
      this.setAttribute('data-popover-open', 'false')
    }
  }
  if (!HTMLElement.prototype.togglePopover) {
    HTMLElement.prototype.togglePopover = function togglePopover(this: HTMLElement) {
      const showing = this.getAttribute('data-popover-open') === 'true'
      if (showing) this.hidePopover()
      else this.showPopover()
      return !showing
    }
  }
}
