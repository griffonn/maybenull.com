"""Runs in Pyodide. Runs a script in the Monty sandbox and answers its calls.

The script can reach one thing outside the sandbox: `liteparse()`. When it calls it,
Monty pauses, this file awaits LiteParse (which runs in JavaScript, next to Pyodide,
not inside it) and Monty resumes with plain dicts and lists. The file's bytes never
enter the sandbox.
"""

from pydantic_monty import FunctionSnapshot, Monty, MontyComplete, MontyError, NameLookupSnapshot

LIMITS = {'max_duration_secs': 5.0, 'max_memory': 128 * 1024 * 1024, 'max_recursion_depth': 200}
MAX_PRINT = 100_000


async def run(code, parse):
    """Returns {'output': printed text, 'result': repr of the last expression, 'error': str or None}."""
    printed = []
    size = 0

    def on_print(_stream, text):
        nonlocal size
        if size < MAX_PRINT:
            printed.append(text[: MAX_PRINT - size])
        size += len(text)

    document = None
    result = error = None
    try:
        step = Monty(code, script_name='script.py').start(limits=LIMITS, print_callback=on_print)
        while not isinstance(step, MontyComplete):
            if isinstance(step, NameLookupSnapshot):
                step = step.resume()  # an unknown name: NameError
                continue
            if not isinstance(step, FunctionSnapshot):
                raise RuntimeError('this page does not run async scripts: call liteparse() without await')
            if step.is_os_function:
                step = step.resume({'exception': PermissionError('the sandbox has no files, network or environment')})
            elif step.function_name != 'liteparse':
                step = step.resume({'exception': NameError(f"name '{step.function_name}' is not defined")})
            elif step.args or step.kwargs:
                step = step.resume({'exception': TypeError('liteparse() takes no arguments')})
            else:
                if document is None:
                    try:
                        document = (await parse()).to_py()
                    except Exception as e:
                        step = step.resume({'exception': RuntimeError(f'liteparse failed: {e}')})
                        continue
                step = step.resume({'return_value': document})
        if step.output is not None:
            result = repr(step.output)[:MAX_PRINT]
    except MontyError as e:
        error = e.display() if hasattr(e, 'display') else str(e)
    except Exception as e:
        error = f'{type(e).__name__}: {e}'
    if size > MAX_PRINT:
        printed.append('\n… output cut off')
    return {'output': ''.join(printed), 'result': result, 'error': error}
