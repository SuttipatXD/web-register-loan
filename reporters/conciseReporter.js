// Terminal reporter: one line per finished test — "<mark> [mobile|desktop] [<loan group>] <test case name>".
// Errors, steps and attachments stay in the HTML report (npm run report).

const group = (process.env.LOAN_GROUP || 'moih').toLowerCase();
const MARK = { passed: '✓', failed: '✗', timedOut: '✗', interrupted: '✗', skipped: '-' };

class ConciseReporter {
  constructor() {
    this.counts = { ok: 0, bad: 0, skip: 0 };
  }

  printsToStdio() {
    return true;
  }

  onTestEnd(test, result) {
    const status = result.status;
    if (status === 'passed') this.counts.ok++;
    else if (status === 'skipped') this.counts.skip++;
    else this.counts.bad++;

    const use = test.parent.project()?.use ?? {};
    const platform = use.isMobile ? 'mobile' : 'desktop';
    console.log(`${MARK[status] ?? '?'} [${platform}] [${group}] ${test.title}`);
  }

  onEnd() {
    const { ok, bad, skip } = this.counts;
    console.log(`\nผ่าน ${ok} · ล้ม ${bad} · ข้าม ${skip}`);
  }
}

module.exports = ConciseReporter;
