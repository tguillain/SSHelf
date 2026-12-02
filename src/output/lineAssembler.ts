const ESC = '\x1b';
const BEL = '\x07';

type State = 'text' | 'escape' | 'csi' | 'string' | 'stringEscape' | 'charset';

/**
 * Turns a raw terminal stream into plain lines, the way the screen would show them:
 * colours and other control codes are dropped, a carriage return rewinds the line (so a
 * progress bar keeps only its last state), backspace steps back, and "erase line" clears.
 */
export class LineAssembler {
  private line: string[] = [];
  private column = 0;
  private state: State = 'text';
  private parameters = '';

  feed(text: string): string[] {
    const done: string[] = [];
    for (const character of text) {
      switch (this.state) {
        case 'text':
          this.text(character, done);
          break;
        case 'escape':
          this.escape(character);
          break;
        case 'csi':
          this.csi(character);
          break;
        case 'string':
          if (character === BEL) {
            this.state = 'text';
          } else if (character === ESC) {
            this.state = 'stringEscape';
          }
          break;
        case 'stringEscape':
          this.state = character === '\\' ? 'text' : 'string';
          break;
        case 'charset':
          this.state = 'text';
          break;
      }
    }
    return done;
  }

  /** The line still being written, if any; used when a recording stops. */
  flush(): string | null {
    const rest = this.current();
    this.line = [];
    this.column = 0;
    return rest === '' ? null : rest;
  }

  private current() {
    return this.line.join('').replace(/\s+$/, '');
  }

  private text(character: string, done: string[]) {
    if (character === ESC) {
      this.state = 'escape';
    } else if (character === '\n') {
      done.push(this.current());
      this.line = [];
      this.column = 0;
    } else if (character === '\r') {
      this.column = 0;
    } else if (character === '\b') {
      this.column = Math.max(0, this.column - 1);
    } else if (character === '\t' || character >= ' ') {
      if (character === '\x7f') {
        return;
      }
      while (this.line.length < this.column) {
        this.line.push(' ');
      }
      this.line[this.column] = character;
      this.column += 1;
    }
  }

  private escape(character: string) {
    if (character === '[') {
      this.state = 'csi';
      this.parameters = '';
    } else if (character === ']' || character === 'P' || character === '_' || character === '^' || character === 'X') {
      this.state = 'string';
    } else if (character === '(' || character === ')' || character === '*' || character === '+' || character === '#') {
      this.state = 'charset';
    } else {
      this.state = 'text';
    }
  }

  private csi(character: string) {
    if (character < '@' || character > '~') {
      this.parameters += character;
      return;
    }
    this.state = 'text';
    if (character === 'K') {
      const mode = this.parameters === '' ? 0 : Number.parseInt(this.parameters, 10);
      if (mode === 0) {
        this.line = this.line.slice(0, this.column);
      } else if (mode === 1) {
        this.line = this.line.map((existing, index) => (index < this.column ? ' ' : existing));
      } else if (mode === 2) {
        this.line = [];
      }
    } else if (character === 'G') {
      const target = Number.parseInt(this.parameters || '1', 10);
      this.column = Math.max(0, (Number.isNaN(target) ? 1 : target) - 1);
    } else if (character === 'D') {
      this.column = Math.max(0, this.column - Number.parseInt(this.parameters || '1', 10));
    } else if (character === 'C') {
      this.column += Number.parseInt(this.parameters || '1', 10);
    }
  }
}
