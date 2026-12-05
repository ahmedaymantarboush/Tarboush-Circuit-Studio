# State honesty: checks that could not tell whether they ran

Three cases from one day of review where a test or a panel said something true-looking and could not have failed. Each entry states what happened, what the fix was, and the rule it leaves behind. The rule is the point; the case is the evidence.

## The pacing keep-up tolerance survived a mutation

The pacing row's keep-up tolerance survived a mutation. Widening it from 2 percent to 10 percent left every test green, because the tests compared the boundary with the exported constant, so they would have passed for any value. A check that reads its expected value from the thing it checks cannot fail when that thing changes. The fix was not a wider assertion. It was to pin the literals: 0.99x keeps up, 0.97x and 0.95x are dropping, a 0.5 percent dropped share is fine and 2 percent is dropping. Re-run, widening to 10 percent, tightening to 0.5 percent and moving the share line to 10 percent each fail a test. The rule for the next test: when the property is a number, a constant that names it is not evidence. Pin the number, then mutate the constant and watch the test fail. (All figures here are from a test harness, not from a real machine.)
