# GNU Make on native Windows. No Make required when using start.cmd directly.
SHELL := cmd.exe
.SHELLFLAGS := /d /s /c
.DEFAULT_GOAL := start
.NOTPARALLEL:
.PHONY: start setup demo server stop logs check help

start:
	@call start.cmd start

setup:
	@call start.cmd setup

demo:
	@call start.cmd demo

server:
	@call start.cmd server

stop:
	@call start.cmd stop

logs:
	@call start.cmd logs

check:
	@call start.cmd check

help:
	@call start.cmd help
