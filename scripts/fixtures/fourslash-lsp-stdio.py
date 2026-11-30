"""Drive one fixed LSP session; framing and process failures remain observable."""
import json
import os
import re
import select
import signal
import subprocess
import sys
import tempfile
import time


class Transport:
    def __init__(self, child):
        self.child = child
        self.buffer = bytearray()
        self.deadline = time.monotonic() + 6
        self.server_requests = []

    def send(self, **message):
        payload = json.dumps({'jsonrpc': '2.0', **message}, ensure_ascii=False).encode('utf8')
        self.child.stdin.write(f'Content-Length: {len(payload)}\r\n\r\n'.encode() + payload)
        self.child.stdin.flush()

    def receive(self):
        while True:
            frame = self.buffer.find(b'\r\n\r\n')
            if frame != -1:
                header = re.fullmatch(rb'Content-Length: ([0-9]{1,7})', self.buffer[:frame], re.I)
                if not header:
                    raise ValueError('invalid LSP frame header')
                count = int(header[1])
                if count > 1024 * 1024:
                    raise ValueError('LSP response exceeds the byte limit')
                start = frame + 4
                if len(self.buffer) >= start + count:
                    msg = json.loads(self.buffer[start:start + count])
                    del self.buffer[:start + count]
                    if not isinstance(msg, dict) or msg.get('jsonrpc') != '2.0':
                        raise ValueError('invalid JSON-RPC envelope')
                    return msg
            elif len(self.buffer) > 256:
                raise ValueError('oversized LSP frame header')
            left = self.deadline - time.monotonic()
            if left <= 0 or not select.select([self.child.stdout], [], [], left)[0]:
                raise TimeoutError('LSP response timeout')
            chunk = os.read(self.child.stdout.fileno(), 65536)
            if not chunk:
                raise EOFError('LSP stdout closed before the response')
            self.buffer.extend(chunk)

    def request(self, request_id, method, params):
        self.send(id=request_id, method=method, params=params)
        for _ in range(512):
            msg = self.receive()
            if 'method' in msg:
                if not isinstance(msg['method'], str):
                    raise ValueError('invalid JSON-RPC method')
                if 'id' not in msg:
                    continue
                name = msg['method']
                self.server_requests.append(name)
                if name == 'workspace/configuration':
                    self.send(id=msg['id'], result=[{} if i.get('section') == 'js/ts' else None for i in msg['params']['items']])
                elif name in {'client/registerCapability', 'client/unregisterCapability', 'window/workDoneProgress/create'}:
                    self.send(id=msg['id'], result=None)
                else:
                    self.send(id=msg['id'], error={'code': -32601, 'message': 'Method not found'})
                continue
            if msg.get('id') != request_id or ('error' in msg) == ('result' in msg):
                raise ValueError('unexpected JSON-RPC response')
            return {key: msg[key] for key in ('error', 'result') if key in msg}
        raise ValueError('too many messages before the LSP response')


def run(binary, cwd, plan):
    responses = []
    initialization = None
    status, reason = 'returned', None
    with tempfile.TemporaryFile() as stderr:
        child = subprocess.Popen([binary, '--lsp', '--stdio'], cwd=cwd,
                                 env={'HOME': cwd, 'TMPDIR': cwd, 'PATH': '/nonexistent'},
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=stderr, start_new_session=True)
        transport = Transport(child)
        try:
            initialization = transport.request(0, 'initialize', plan['initialize'])
            if 'result' not in initialization or not isinstance(initialization['result'], dict):
                raise ValueError('checker rejected initialization')
            if initialization['result'].get('capabilities', {}).get('positionEncoding') != 'utf-8':
                raise ValueError('checker did not negotiate the official UTF-8 positions')
            transport.send(method='initialized', params={})
            for action in plan['actions']:
                if 'id' in action:
                    response = transport.request(action['id'], action['method'], action['params'])
                    responses.append({'id': action['id'], 'method': action['method'], 'response': response})
                else:
                    transport.send(**action)
        except (TimeoutError, subprocess.TimeoutExpired) as error:
            status, reason = 'timeout', str(error)
        except (EOFError, BrokenPipeError) as error:
            status, reason = 'ended-early', str(error)
        except (ValueError, KeyError, TypeError, AttributeError) as error:
            status, reason = 'protocol-error', str(error)
        finally:
            if not child.stdin.closed:
                try:
                    child.stdin.close()
                except BrokenPipeError:
                    pass
            try:
                child.wait(timeout=1)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid, signal.SIGKILL)
                child.wait(timeout=1)
                if status == 'returned':
                    status, reason = 'timeout', 'server did not exit after stdin closed'
            child.stdout.close()
        stderr.seek(0)
        return {'status': status, 'reason': reason, 'exitCode': child.returncode, 'stderr': stderr.read(8192).decode('utf8', 'replace'),
                'initialization': initialization, 'responses': responses, 'serverRequests': transport.server_requests}


if __name__ == '__main__':
    print(json.dumps(run(sys.argv[1], sys.argv[2], json.load(sys.stdin))))
