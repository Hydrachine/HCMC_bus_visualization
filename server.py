from flask import Flask, send_from_directory
import os

app = Flask(__name__, static_folder='frontend')

@app.route('/')
def index():
    return send_from_directory('frontend', 'index.html')

@app.route('/<path:path>')
def static_file(path):
    return send_from_directory('frontend', path)

@app.route('/data/<path:filename>')
def data_file(filename):
    return send_from_directory('mapdata', filename)

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=6767)