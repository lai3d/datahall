"""Offline checks for the job-interval converter. No public trace download needed."""
import datetime as dt
import io
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

import workload_trace as trace

DAY = dt.date(2020, 5, 18)
HEADER = "user,gpu_num,start_time,end_time,state\n"


def sample(*rows):
    return trace.aggregate(io.StringIO(HEADER + "\n".join(rows)), DAY, 16)


class TestWorkloadTrace(unittest.TestCase):
    def test_carry_in_replacement_at_boundary_and_subhour_peak(self):
        counts = sample(
            "u1,16,2020-05-17 21:00:00,2020-05-18 01:00:00,COMPLETED",
            "u2,16,2020-05-18 01:00:00,2020-05-19 02:00:00,FAILED",
            "u3,16,2020-05-18 01:09:33,2020-05-18 01:12:00,CANCELLED",
            "u4,16,2020-05-18 01:12:00,2020-05-18 01:59:59,TIMEOUT",
            "u5,16,2020-05-18 01:12:00,2020-05-18 01:12:00,FAILED",
        )
        self.assertEqual(len(counts), 24)
        self.assertEqual(counts[:3], [("00:00", 16, 1, 1), ("01:00", 16, 1, 2), ("02:00", 16, 1, 1)])
        self.assertEqual(counts[-1], ("23:00", 16, 1, 1))

    def test_ignores_other_job_sizes_and_intervals_outside_this_day(self):
        counts = sample(
            "u1,8,2020-05-18 03:00:00,2020-05-18 04:00:00,COMPLETED",
            "u2,16,2020-05-17 23:00:00,2020-05-18 00:00:00,COMPLETED",
            "u3,16,2020-05-19 00:00:00,2020-05-19 01:00:00,COMPLETED",
            "u4,16,2020-05-18 23:59:59,2020-05-19 00:00:00,COMPLETED",
        )
        self.assertTrue(all(row[2:] == (0, 0) for row in counts[:-1]))
        self.assertEqual(counts[-1], ("23:00", 16, 0, 1))

    def test_bad_input_reports_the_line_without_private_fields(self):
        for row in ["private,unknown,,,", "private,16,,,", "private,16,2020-05-18 01:00:00,2020-05-18 00:00:00,"]:
            with self.assertRaisesRegex(ValueError, "line 2") as error:
                sample(row)
            self.assertNotIn("private", str(error.exception))
        for header in ["start_time,end_time", "gpu_num,start_time,end_time,gpu_num"]:
            with self.assertRaisesRegex(ValueError, "columns"):
                trace.aggregate(io.StringIO(header), DAY, 16)
        for n in (0, 100001):
            with self.assertRaises(ValueError):
                trace.aggregate(io.StringIO(HEADER), DAY, n)

    def test_cli_only_emits_the_aggregate(self):
        def run(row):
            out, err = io.StringIO(), io.StringIO()
            with patch("sys.argv", ["trace", "--date", str(DAY), "--gpus", "16"]), \
                    patch("sys.stdin", io.StringIO(HEADER + row)), redirect_stdout(out), redirect_stderr(err):
                trace.main()
            return out.getvalue()

        output = run("private,16,2020-05-18 16:09:33,2020-05-18 16:09:34,FAILED")
        self.assertEqual(output.splitlines()[0], "hour,gpus_per_job,jobs_at_start,peak_jobs")
        self.assertEqual(output.splitlines()[17], "16:00,16,0,1")
        self.assertEqual(len(output.splitlines()), 25)
        self.assertNotIn("private", output)
