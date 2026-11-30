"""Run a single CLI command with a raw pseudo-terminal on stdout and stderr."""
import base64
import errno
import json
import os
import pty
import select
import signal
import subprocess
import sys
import time
import tty


def run():
    cwd, binary, *argv = sys.argv[1:]
    env = json.load(sys.stdin)
    output = bytearray()
    master, slave = pty.openpty()
    child = None
    try:
        tty.setraw(slave)  # Keep LF and ANSI bytes; disable terminal line translation.
        child = subprocess.Popen([binary, *argv], cwd=cwd, env=env,
                                 stdin=subprocess.DEVNULL, stdout=slave, stderr=slave,
                                 start_new_session=True)
        os.close(slave)
        slave = None
        deadline = time.monotonic() + 5
        timed_out = False
        while True:
            time_left = deadline - time.monotonic()
            if time_left <= 0 or not select.select([master], [], [], time_left)[0]:
                timed_out = True
                break
            try:
                part = os.read(master, 64 * 1024)
            except OSError as error:
                if error.errno != errno.EIO:  # Linux/macOS PTY peer closed.
                    raise
                break
            if not part:
                break
            output.extend(part)
            if len(output) > 256 * 1024:
                raise RuntimeError('terminal capture exceeds byte limit')
        if not timed_out:
            try:
                child.wait(timeout=max(0, deadline - time.monotonic()))
            except subprocess.TimeoutExpired:
                timed_out = True
        return {'state': 'timeout' if timed_out else 'exit', 'status': child.returncode,
                'terminal': base64.b64encode(output).decode('ascii')}
    finally:
        if child is not None and child.poll() is None:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            child.wait(timeout=2)
        if slave is not None:
            os.close(slave)
        os.close(master)


if __name__ == '__main__':
    print(json.dumps(run()))
